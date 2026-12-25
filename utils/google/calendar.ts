import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/utils/supabase/service";
import { providerErrorMessage } from "@/app/lib/provider-error";
import { backfillEncryptedColumns } from "@/app/lib/secrets/backfill";
import {
  encryptGoogleToken,
  GOOGLE_TOKENS_TABLE,
  readGoogleToken,
} from "@/utils/google/tokens";

const TOKEN_REFRESH_MARGIN_MS = 60_000;

export type CalendarEvent = {
  id: string;
  eventId: string;
  summary: string;
  start: string;
  end: string;
  allDay: boolean;
  startTimeZone: string | null;
  endTimeZone: string | null;
  calendarId: string;
  calendarSummary: string;
  calendarColor: string;
  writable: boolean;
  // Optional detail fields (the watch's event screen); absent on synthetic events.
  location?: string | null;
  description?: string | null;
};

export type CalendarListEntry = {
  id: string;
  summary: string;
  color: string;
  writable: boolean;
};

type TokenRow = {
  access_token: string;
  refresh_token: string;
  expires_at: string;
  scopes: string;
};

type GoogleEvent = {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  status?: string;
  start?: {
    date?: string;
    dateTime?: string;
    timeZone?: string;
  };
  end?: {
    date?: string;
    dateTime?: string;
    timeZone?: string;
  };
};

type GoogleCalendarListEntry = {
  id: string;
  summary?: string;
  backgroundColor?: string;
  accessRole?: string;
};

function isWritableRole(role: string | undefined): boolean {
  return role === "owner" || role === "writer";
}

/**
 * Whether a 403 is Google's standing "not yours to read". It answers 403 for a
 * rate or usage limit as well, and then the calendar is only missing for now.
 */
async function isPlainRefusal(response: Response): Promise<boolean> {
  const body = (await response.json().catch(() => null)) as {
    error?: { errors?: Array<{ reason?: string }> };
  } | null;
  const reason = body?.error?.errors?.[0]?.reason;
  return reason === "forbidden" || reason === "insufficientPermissions";
}

async function fetchCalendarEvents(
  token: string,
  calendar: GoogleCalendarListEntry,
  {
    timeMin,
    timeMax,
  }: {
    timeMin: string;
    timeMax: string;
  },
  { allowForbidden = false, onSkipped }: { allowForbidden?: boolean; onSkipped?: () => void } = {},
): Promise<CalendarEvent[]> {
  const url = new URL(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendar.id,
    )}/events`,
  );
  url.searchParams.set("timeMin", timeMin);
  url.searchParams.set("timeMax", timeMax);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "250");

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (response.status === 403 && allowForbidden) {
    if (onSkipped !== undefined && !(await isPlainRefusal(response))) onSkipped();
    return [];
  }
  if (response.status === 401 || response.status === 403) {
    throw new GoogleCalendarConnectionError();
  }
  if (!response.ok) throw new Error("calendar request failed");

  const payload = (await response.json()) as { items?: GoogleEvent[] };

  return (payload.items ?? [])
    .filter((event) => event.status !== "cancelled")
    .map((event) => {
      const start = event.start?.dateTime ?? event.start?.date ?? "";
      const end = event.end?.dateTime ?? event.end?.date ?? start;
      return {
        id: `${calendar.id}:${event.id}`,
        eventId: event.id,
        summary: event.summary ?? "untitled event",
        start,
        end,
        allDay: Boolean(event.start?.date),
        startTimeZone: event.start?.timeZone ?? null,
        endTimeZone: event.end?.timeZone ?? null,
        calendarId: calendar.id,
        calendarSummary: calendar.summary ?? "google calendar",
        calendarColor: calendar.backgroundColor ?? "#6d8fe8",
        writable: isWritableRole(calendar.accessRole),
        location: event.location ?? null,
        description: event.description ?? null,
      };
    })
    .filter((event) => event.start);
}

export class GoogleCalendarConnectionError extends Error {
  /**
   * Google's own error code for a refused token refresh ("invalid_grant",
   * "invalid_client", ...), or "unknown" when the body carried none and for
   * every other way this connection can be broken. It is a short stable code,
   * never provider free text, so an unattended caller can classify the failure
   * (the v2 watchdog stores it as a feed run's error class).
   */
  readonly code: string;

  constructor(
    message = "google calendar connection failed — sign out and back in to refresh permissions",
    code = "unknown",
  ) {
    super(message);
    this.code = code;
  }
}

/** Google's token endpoint answers with a snake_case code. Anything else is free text. */
const GOOGLE_ERROR_CODE = /^[a-z][a-z0-9_]{0,39}$/;

async function refreshErrorCode(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => null)) as { error?: unknown } | null;
  const code = payload?.error;
  return typeof code === "string" && GOOGLE_ERROR_CODE.test(code) ? code : "unknown";
}

type LoadedTokens = {
  row: TokenRow;
  legacy: boolean;
  client: SupabaseClient;
};

// Decrypt the row, or report it as a legacy plaintext one. Ciphertext that
// will not open is a broken connection, never a token to try against Google.
function openTokenRow(userId: string, stored: TokenRow): Omit<LoadedTokens, "client"> {
  let access: { value: string; legacy: boolean };
  let refresh: { value: string; legacy: boolean };
  try {
    access = readGoogleToken(userId, "access_token", stored.access_token);
    refresh = readGoogleToken(userId, "refresh_token", stored.refresh_token);
  } catch {
    throw new GoogleCalendarConnectionError();
  }
  return {
    row: {
      ...stored,
      access_token: access.value,
      refresh_token: refresh.value,
    },
    legacy: access.legacy || refresh.legacy,
  };
}

// Load the token row on the SERVICE client when one is configured: migration
// 0058 revokes the anon/authenticated SELECT on the token columns, so after it
// lands the cookie client cannot read them at all. The service client bypasses
// RLS, hence the explicit user_id filter — the app/lib/mcp/* scoping
// invariant. It is also authoritative: if it finds no row, none exists.
//
// The cookie-client path stays only as a fallback for a deployment with no
// service-role key, where it keeps working until 0058 is applied.
async function loadTokenRow(userId: string): Promise<LoadedTokens> {
  const columns = "access_token, refresh_token, expires_at, scopes";

  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const service = createServiceClient();
    const { data } = await service
      .from(GOOGLE_TOKENS_TABLE)
      .select(columns)
      .eq("user_id", userId)
      .maybeSingle();
    if (!data) throw new GoogleCalendarConnectionError();
    return { ...openTokenRow(userId, data as TokenRow), client: service };
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from(GOOGLE_TOKENS_TABLE)
    .select(columns)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) throw new GoogleCalendarConnectionError();
  return { ...openTokenRow(userId, data as TokenRow), client: supabase };
}

async function getValidAccessToken(userId: string): Promise<string> {
  const { row, legacy, client: supabase } = await loadTokenRow(userId);
  const expiresAt = new Date(row.expires_at).getTime();
  if (expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS) {
    // Lazy migration, scheduled HERE rather than in loadTokenRow: on the
    // refresh path below the update already writes ciphertext, and a backfill
    // racing it would put the stale access token back under a fresh
    // expires_at — a 401 the user would read as "reconnect Google".
    if (legacy) {
      backfillEncryptedColumns(supabase, GOOGLE_TOKENS_TABLE, userId, () => ({
        access_token: encryptGoogleToken(
          userId,
          "access_token",
          row.access_token,
        ),
        refresh_token: encryptGoogleToken(
          userId,
          "refresh_token",
          row.refresh_token,
        ),
      }), { access_token: row.access_token, expires_at: row.expires_at });
    }
    return row.access_token;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new GoogleCalendarConnectionError();

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: row.refresh_token,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    const code = await refreshErrorCode(response);
    // One line, the code and nothing else: the body can name the account and
    // the request carried the refresh token.
    console.warn(`google token refresh failed: ${code}`);
    throw new GoogleCalendarConnectionError(undefined, code);
  }

  const refreshed = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    scope?: string;
  };

  if (!refreshed.access_token || !refreshed.expires_in) {
    throw new GoogleCalendarConnectionError();
  }

  const nextExpiresAt = new Date(
    Date.now() + refreshed.expires_in * 1000,
  ).toISOString();
  const nextRefreshToken = refreshed.refresh_token ?? row.refresh_token;
  const nextScopes = refreshed.scope ?? row.scopes;

  const { error: updateError } = await supabase
    .from(GOOGLE_TOKENS_TABLE)
    .update({
      access_token: encryptGoogleToken(
        userId,
        "access_token",
        refreshed.access_token,
      ),
      refresh_token: encryptGoogleToken(
        userId,
        "refresh_token",
        nextRefreshToken,
      ),
      expires_at: nextExpiresAt,
      scopes: nextScopes,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);

  if (updateError) throw new GoogleCalendarConnectionError();

  return refreshed.access_token;
}

// `onSkipped` is told when a calendar that could be read is missing from the
// answer (a rate limit, say). One that was never the account's to read is not.
export async function listEvents(
  userId: string,
  {
    timeMin,
    timeMax,
  }: {
    timeMin: string;
    timeMax: string;
  },
  onSkipped?: () => void,
): Promise<CalendarEvent[]> {
  const token = await getValidAccessToken(userId);
  const url = new URL(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList",
  );
  url.searchParams.set("showHidden", "true");
  url.searchParams.set("maxResults", "250");

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (response.status === 401 || response.status === 403) {
    if (onSkipped !== undefined && !(await isPlainRefusal(response))) onSkipped();
    return fetchCalendarEvents(
      token,
      {
        id: "primary",
        summary: "google calendar",
        backgroundColor: "#6d8fe8",
      },
      { timeMin, timeMax },
    );
  }
  if (!response.ok) throw new Error("calendar list request failed");

  const payload = (await response.json()) as {
    items?: GoogleCalendarListEntry[];
  };
  const calendars = (payload.items ?? []).filter(
    (calendar) => calendar.id && calendar.accessRole !== "freeBusyReader",
  );
  if (calendars.length === 0) {
    return fetchCalendarEvents(
      token,
      {
        id: "primary",
        summary: "google calendar",
        backgroundColor: "#6d8fe8",
      },
      { timeMin, timeMax },
    );
  }

  const events = await Promise.all(
    calendars.map((calendar) =>
      fetchCalendarEvents(
        token,
        calendar,
        { timeMin, timeMax },
        { allowForbidden: true, onSkipped },
      ),
    ),
  );

  return events.flat().sort((a, b) => a.start.localeCompare(b.start));
}

export async function listCalendars(
  userId: string,
): Promise<CalendarListEntry[]> {
  const token = await getValidAccessToken(userId);
  const url = new URL(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList",
  );
  url.searchParams.set("showHidden", "true");
  url.searchParams.set("maxResults", "250");

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (response.status === 401 || response.status === 403) {
    throw new GoogleCalendarConnectionError();
  }
  if (!response.ok) throw new Error("calendar list request failed");

  const payload = (await response.json()) as {
    items?: GoogleCalendarListEntry[];
  };

  return (payload.items ?? [])
    .filter((c) => c.id && c.accessRole !== "freeBusyReader")
    .map((c) => ({
      id: c.id,
      summary: c.summary ?? "google calendar",
      color: c.backgroundColor ?? "#6d8fe8",
      writable: isWritableRole(c.accessRole),
    }));
}

// Insert a real Google Calendar event (used to push a time-blocked task out).
// Returns the created event's id. One-way: Mindboard writes; Google is never
// a source of task truth.
export async function createEvent(
  userId: string,
  calendarId: string,
  body: {
    summary: string;
    start: { date?: string; dateTime?: string; timeZone?: string };
    end: { date?: string; dateTime?: string; timeZone?: string };
    description?: string;
  },
): Promise<string> {
  const token = await getValidAccessToken(userId);
  const url = new URL(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId,
    )}/events`,
  );

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (response.status === 401) {
    throw new GoogleCalendarConnectionError(
      "google rejected the access token — sign out and back in",
    );
  }
  if (response.status === 403) {
    throw new GoogleCalendarConnectionError(
      "google calendar write access not granted — sign out and back in to authorize the calendar.events scope",
    );
  }
  if (!response.ok) {
    const detail = providerErrorMessage(await response.text().catch(() => ""));
    throw new Error(`event create failed: ${response.status}${detail ? ` ${detail}` : ""}`);
  }
  const payload = (await response.json()) as { id?: string };
  if (!payload.id) throw new Error("event create returned no id");
  return payload.id;
}

export async function updateEvent(
  userId: string,
  calendarId: string,
  eventId: string,
  patch: {
    start: { date?: string; dateTime?: string; timeZone?: string };
    end: { date?: string; dateTime?: string; timeZone?: string };
  },
): Promise<void> {
  const token = await getValidAccessToken(userId);
  const url = new URL(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      calendarId,
    )}/events/${encodeURIComponent(eventId)}`,
  );

  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(patch),
  });

  if (response.status === 401) {
    throw new GoogleCalendarConnectionError(
      "google rejected the access token — sign out and back in",
    );
  }
  if (response.status === 403) {
    throw new GoogleCalendarConnectionError(
      "google calendar write access not granted — sign out and back in to authorize the calendar.events scope",
    );
  }
  if (!response.ok) {
    const detail = providerErrorMessage(await response.text().catch(() => ""));
    throw new Error(`event update failed: ${response.status}${detail ? ` ${detail}` : ""}`);
  }
}

export async function listEventsForCalendar(
  userId: string,
  calendarId: string,
  range: { timeMin: string; timeMax: string },
): Promise<CalendarEvent[]> {
  const token = await getValidAccessToken(userId);
  return fetchCalendarEvents(
    token,
    {
      id: calendarId,
      summary: "google calendar",
      backgroundColor: "#6d8fe8",
    },
    range,
    { allowForbidden: true },
  );
}
