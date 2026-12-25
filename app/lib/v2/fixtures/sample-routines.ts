// The sample desk's routines. EVERYTHING HERE IS FICTIONAL: no title or time
// describes anybody. The sample day is a Wednesday, so three land on it (one
// ticked, one at a time agreed for the day, one with no time) and two do not.

import { SAMPLE_DATE } from "@/app/lib/v2/fixtures/sample-base";
import { buildRoutines, type RoutineRule, type RoutinesScreenData } from "@/app/lib/v2/view/routines";

function rule(over: Partial<RoutineRule> & Pick<RoutineRule, "id" | "title" | "frequency">): RoutineRule {
  return {
    weekdays: null,
    day_of_month: null,
    interval_days: null,
    start_date: null,
    due_time: null,
    duration_min: null,
    tag: null,
    ...over,
  };
}

export function sampleRoutines(): RoutinesScreenData {
  return buildRoutines({
    date: SAMPLE_DATE,
    rules: [
      rule({ id: "r-plants", title: "Water the plants", frequency: "daily", due_time: "08:00:00", duration_min: 10 }),
      rule({
        id: "r-swim",
        title: "Swim lengths",
        frequency: "weekly",
        weekdays: [1, 3, 5],
        due_time: "17:00:00",
        duration_min: 45,
      }),
      rule({ id: "r-desk", title: "Clear the workbench", frequency: "daily" }),
      rule({ id: "r-bins", title: "Put the bins out", frequency: "weekly", weekdays: [4], due_time: "20:00:00" }),
      rule({ id: "r-rent", title: "Send the studio rent", frequency: "monthly", day_of_month: 1 }),
    ],
    done: [{ rule_id: "r-plants", occurred_on: SAMPLE_DATE }],
    slots: [{ rule_id: "r-swim", occurred_on: SAMPLE_DATE, start_time: "18:15:00", duration_min: null, gcal_event_id: null }],
  });
}
