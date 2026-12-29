"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  format,
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  isSameMonth,
  isSameDay,
} from "date-fns";
import { ja } from "date-fns/locale";
import {
  calendarDateFromKey,
  calendarDayKey,
  eventOccursOn,
  formatCalendarEventTime,
  type EventDates,
} from "@/src/utils/eventDates";

type CalendarEvent = EventDates & {
  id: string;
  title: string;
  category: string;
  location: string;
};

const categoryColors: Record<string, string> = {
  festival: "bg-red-500",
  food: "bg-amber-500",
  music: "bg-sky-500",
  sports: "bg-emerald-500",
  art: "bg-purple-500",
  workshop: "bg-pink-500",
  market: "bg-orange-500",
  other: "bg-slate-300",
};

export default function EventCalendar({ events, todayKey }: { events: CalendarEvent[]; todayKey: string }) {
  const [currentMonth, setCurrentMonth] = useState(() => calendarDateFromKey(todayKey));
  const [selectedDate, setSelectedDate] = useState<Date | null>(() => calendarDateFromKey(todayKey));

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart);
  const endDate = endOfWeek(monthEnd);

  // 初日から最終日まで、両端を含む全日に表示。
  const selectedDateEvents = selectedDate
    ? events.filter((e) => eventOccursOn(e, calendarDayKey(selectedDate)))
    : [];

  return (
    <div className="flex flex-col gap-4">
      {/* カレンダー本体 */}
      <div className="w-full bg-white rounded-[32px] border border-slate-100 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-8 py-6 border-b border-slate-50">
          <button
            onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
            className="text-slate-300 hover:text-slate-900 transition-colors font-black text-[10px] tracking-widest uppercase"
          >
            Prev
          </button>
          <span className="text-sm font-black tracking-widest text-slate-900">
            {format(currentMonth, "yyyy年 M月", { locale: ja })}
          </span>
          <button
            onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}
            className="text-slate-300 hover:text-slate-900 transition-colors font-black text-[10px] tracking-widest uppercase"
          >
            Next
          </button>
        </div>
        <div className="grid grid-cols-7 bg-slate-50/50">
          {["日", "月", "火", "水", "木", "金", "土"].map((day, i) => (
            <div key={i} className={`py-3 text-center text-[10px] font-black text-slate-400 ${i === 0 ? "text-rose-400" : i === 6 ? "text-sky-400" : ""}`}>
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 p-1">
          {(() => {
            const rows = [];
            let days = [];
            let day = startDate;
            while (day <= endDate) {
              for (let i = 0; i < 7; i++) {
                const cloneDay = day;
                const cellKey = calendarDayKey(cloneDay);
                const dayEvents = events.filter((e) => eventOccursOn(e, cellKey));
                const isSelected = selectedDate && isSameDay(day, selectedDate);
                const isToday = cellKey === todayKey;

                days.push(
                  <button
                    type="button"
                    key={cellKey}
                    aria-label={`${cellKey} (${dayEvents.length}件)`}
                    aria-pressed={Boolean(isSelected)}
                    onClick={() => setSelectedDate(cloneDay)}
                    className={`relative aspect-square p-2 border border-slate-50 transition-all cursor-pointer group text-left ${
                      !isSameMonth(day, monthStart) ? "opacity-10" : "hover:bg-yellow-50"
                    } ${isSelected ? "bg-yellow-100/50" : ""}`}
                  >
                    <span
                      className={`text-[10px] font-black transition-all ${
                        isSelected ? "text-slate-900 scale-125" : isToday ? "text-lime-600 underline decoration-2 underline-offset-4" : "text-slate-400"
                      }`}
                    >
                      {format(day, "d")}
                    </span>
                    <span aria-hidden="true" className="absolute bottom-2 left-0 right-0 flex justify-center gap-0.5">
                      {dayEvents.slice(0, 3).map((e) => (
                        <span key={e.id} className={`h-1 w-1 rounded-full ${categoryColors[e.category] || "bg-slate-200"}`} />
                      ))}
                    </span>
                  </button>
                );
                day = addDays(day, 1);
              }
              rows.push(<React.Fragment key={day.toString()}>{days}</React.Fragment>);
              days = [];
            }
            return rows;
          })()}
        </div>
      </div>

      {/* 選択した日のスケジュール表示 */}
      <div className="rounded-[32px] bg-white p-6 border border-slate-100 shadow-sm transition-all animate-in fade-in slide-in-from-top-2">
        <h3 className="text-[9px] font-black uppercase tracking-[0.3em] text-slate-300 mb-4 flex justify-between items-center">
          <span>Schedule / {selectedDate ? format(selectedDate, "M月d日", { locale: ja }) : "Select Date"}</span>
        </h3>
        
        <div className="space-y-3">
          {selectedDateEvents.length > 0 ? (
            selectedDateEvents.map((event) => {
              return (
                <Link 
                  href={`/events/${event.id}`} 
                  key={event.id} 
                  className="block flex flex-col gap-1 border-l-4 border-slate-900 pl-4 py-2 hover:bg-slate-50 transition-colors group cursor-pointer"
                >
                  <span className="text-[8px] font-black uppercase tracking-widest text-lime-600">
                    {event.category}
                  </span>
                  <p className="text-xs font-black text-slate-900 leading-tight group-hover:text-lime-600 transition-colors">
                    {event.title}
                  </p>
                  <p className="text-[9px] font-bold text-slate-400 uppercase tracking-tighter">
                    Time : {formatCalendarEventTime(event)} / Loc : {event.location}
                  </p>
                </Link>
              );
            })
          ) : (
            <p className="text-[9px] font-black text-slate-200 uppercase tracking-[0.4em] text-center py-4">
              No Events
            </p>
          )}
        </div>
      </div>
    </div>
  );
}