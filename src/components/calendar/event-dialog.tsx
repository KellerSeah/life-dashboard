"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import type { CalendarEvent } from "@/lib/db/schema";
import { createEvent, deleteEvent, updateEvent } from "@/lib/actions/calendar";
import { addDays, type ISODate } from "@/lib/dates";
import { instantToZoned } from "@/lib/time";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, useConfirm } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Switch } from "@/components/ui/misc";

export type EventDialogState = { mode: "create"; date: ISODate; time?: string } | { mode: "edit"; event: CalendarEvent } | null;

/** Adds an hour to "HH:MM", rolling into the next day if needed. */
function plusHour(date: ISODate, time: string): { date: ISODate; time: string } {
  const [h, m] = time.split(":").map(Number);
  if (h >= 23) return { date: addDays(date, 1), time: `${String(h - 23).padStart(2, "0")}:${String(m).padStart(2, "0")}` };
  return { date, time: `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}` };
}

export function EventDialog({
  state,
  timezone,
  onClose,
  onSaved,
  onDeleted,
}: {
  state: EventDialogState;
  timezone: string;
  onClose: () => void;
  onSaved?: (e: CalendarEvent) => void;
  onDeleted?: (id: string) => void;
}) {
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      {state && (
        <DialogContent title={state.mode === "edit" ? "Edit event" : "New event"} description={`Times are in ${timezone.replace(/_/g, " ")}.`}>
          <EventForm
            key={state.mode === "edit" ? state.event.id : `${state.date}-${state.time}`}
            state={state}
            timezone={timezone}
            onDone={(e) => {
              onSaved?.(e);
              onClose();
            }}
            onDeleted={(id) => {
              onDeleted?.(id);
              onClose();
            }}
            onCancel={onClose}
          />
        </DialogContent>
      )}
    </Dialog>
  );
}

function EventForm({
  state,
  timezone,
  onDone,
  onDeleted,
  onCancel,
}: {
  state: NonNullable<EventDialogState>;
  timezone: string;
  onDone: (e: CalendarEvent) => void;
  onDeleted: (id: string) => void;
  onCancel: () => void;
}) {
  const save = useSave();
  const confirm = useConfirm();
  const ev = state.mode === "edit" ? state.event : null;

  const init = React.useMemo(() => {
    if (ev?.allDay) return { allDay: true, sd: ev.startDate!, ed: ev.endDate!, st: "09:00", et: "10:00" };
    if (ev) {
      const s = instantToZoned(new Date(ev.startsAt!), timezone);
      const e = instantToZoned(new Date(ev.endsAt!), timezone);
      return { allDay: false, sd: s.date, ed: e.date, st: s.time, et: e.time };
    }
    const date = state.mode === "create" ? state.date : "";
    const st = state.mode === "create" && state.time ? state.time : "09:00";
    const end = plusHour(date, st);
    return { allDay: false, sd: date, ed: end.date, st, et: end.time };
  }, [ev, state, timezone]);

  const [title, setTitle] = React.useState(ev?.title ?? "");
  const [allDay, setAllDay] = React.useState(init.allDay);
  const [startDate, setStartDate] = React.useState(init.sd);
  const [endDate, setEndDate] = React.useState(init.ed);
  const [startTime, setStartTime] = React.useState(init.st);
  const [endTime, setEndTime] = React.useState(init.et);
  const [location, setLocation] = React.useState(ev?.location ?? "");
  const [description, setDescription] = React.useState(ev?.description ?? "");
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  // Keep the end after the start when the start moves forward.
  const changeStartDate = (v: string) => {
    setStartDate(v);
    if (v && endDate < v) setEndDate(v);
  };
  const changeStartTime = (v: string) => {
    setStartTime(v);
    if (v && startDate === endDate && endTime <= v) {
      const n = plusHour(startDate, v);
      setEndDate(n.date);
      setEndTime(n.time);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setError("Title is required.");
    if (!startDate || !endDate) return setError("Choose a start and end date.");
    if (endDate < startDate) return setError("The event can't end before it starts.");
    if (!allDay && startDate === endDate && endTime <= startTime) return setError("The end time must be after the start time.");
    setError(undefined);
    setBusy(true);
    const input = {
      title,
      description,
      location,
      allDay,
      startDate,
      endDate,
      startTime: allDay ? null : startTime,
      endTime: allDay ? null : endTime,
    };
    const res = await save(() => (ev ? updateEvent(ev.id, input) : createEvent(input)), { success: ev ? "Event updated" : "Event added" });
    setBusy(false);
    if (res.ok) onDone(res.data);
    else setError(res.error);
  };

  const remove = async () => {
    if (!ev) return;
    const ok = await confirm({ title: "Delete this event?", description: `“${ev.title}” will be permanently deleted.` });
    if (!ok) return;
    const res = await save(() => deleteEvent(ev.id), { success: "Event deleted" });
    if (res.ok) onDeleted(ev.id);
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Title" htmlFor="ev-title" error={error}>
        <Input id="ev-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus aria-invalid={!!error} placeholder="What's happening?" />
      </Field>

      <label className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium">All day</span>
        <Switch checked={allDay} onCheckedChange={setAllDay} aria-label="All day" />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts" htmlFor="ev-sd">
          <Input id="ev-sd" type="date" value={startDate} onChange={(e) => changeStartDate(e.target.value)} />
        </Field>
        {!allDay ? (
          <Field label="Start time" htmlFor="ev-st">
            <Input id="ev-st" type="time" value={startTime} onChange={(e) => changeStartTime(e.target.value)} />
          </Field>
        ) : (
          <div />
        )}
        <Field label="Ends" htmlFor="ev-ed">
          <Input id="ev-ed" type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        {!allDay && (
          <Field label="End time" htmlFor="ev-et">
            <Input id="ev-et" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </Field>
        )}
      </div>

      <Field label="Location" htmlFor="ev-loc" optional>
        <Input id="ev-loc" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={300} />
      </Field>
      <Field label="Notes" htmlFor="ev-desc" optional>
        <Textarea id="ev-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} rows={3} />
      </Field>

      <DialogFooter className={ev ? "sm:justify-between" : undefined}>
        {ev && (
          <Button type="button" variant="ghost" className="text-destructive" onClick={remove}>
            <Trash2 /> Delete
          </Button>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {ev ? "Save changes" : "Add event"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
