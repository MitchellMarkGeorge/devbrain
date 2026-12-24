// FullCalendar's layout only; everything it looks like comes from the classes below
import { cn } from '../../lib/cn';
import styles from './CalendarView.module.css';

/** Saturday and Sunday, by FullCalendar's day of the week (0 for Sunday). */
const isWeekend = (dow: number) => dow === 0 || dow === 6;

/**
 * DevBrain's FullCalendar theme: a class from the CSS module for each part FullCalendar draws,
 * in place of one of its own themes. `skeleton.css` gives the layout and nothing else.
 */
export const THEME = {
  className: styles.calendar,
  viewClass: styles.calendarView,
  tableHeaderClass: styles.tableHeader,
  // the week and day views' headers, and the month's weekday row
  dayHeaderRowClass: styles.headerRow,
  dayHeaderClass: styles.dayHeader,
  dayHeaderInnerClass: styles.dayHeaderInner,
  dayHeaderDividerClass: styles.headerDivider,
  dayHeaderAlign: 'start' as const,
  // the all-day row
  allDayHeaderClass: styles.allDayHeader,
  allDayHeaderInnerClass: styles.allDayHeaderInner,
  allDayDividerClass: styles.divider,
  // the hours
  slotHeaderRowClass: styles.slotRow,
  slotHeaderClass: styles.slotHeader,
  slotHeaderDividerClass: styles.slotHeaderDivider,
  slotLaneClass: styles.slotLane,
  // a day's column: the line at its start; a weekend's a shade quieter
  dayLaneClass: (info: { dow: number }) =>
    cn(styles.dayLane, isWeekend(info.dow) && styles.weekend),
  dayLaneInnerClass: styles.dayLaneInner,
  // the gutter shows the hours alone, as a calendar's does: now is the red line across today
  nowIndicatorHeaderClass: styles.hidden,
  nowIndicatorLineClass: styles.nowLine,
  // the month's weeks and cells, and the all-day row's cells
  dayRowClass: styles.dayRow,
  dayCellClass: (info: { dow: number }) =>
    cn(styles.dayCell, isWeekend(info.dow) && styles.weekend),
  dayCellInnerClass: styles.dayCellInner,
  dayCellTopClass: styles.dayCellTop,
  dayCellBottomClass: styles.dayCellBottom,
  fillerClass: styles.filler,
  // events: FullCalendar's own frame is bare, the content draws the event
  blockEventClass: styles.blockEvent,
  blockEventInnerClass: styles.eventInner,
  rowEventClass: styles.rowEvent,
  rowEventInnerClass: styles.eventInner,
  columnEventClass: styles.columnEvent,
  columnEventInnerClass: styles.eventInner,
  // a timed item that resizes: FullCalendar takes the elements before and after its content as
  // the handles, and draws them only when they have a class
  columnEventBeforeClass: (info: { isStartResizable: boolean }) =>
    info.isStartResizable ? cn(styles.resizer, styles.resizerStart) : '',
  columnEventAfterClass: (info: { isEndResizable: boolean }) =>
    info.isEndResizable ? cn(styles.resizer, styles.resizerEnd) : '',
  // and an all-day one, along its left and right ends
  rowEventBeforeClass: (info: { isStartResizable: boolean }) =>
    info.isStartResizable ? cn(styles.rowResizer, styles.rowResizerStart) : '',
  rowEventAfterClass: (info: { isEndResizable: boolean }) =>
    info.isEndResizable ? cn(styles.rowResizer, styles.rowResizerEnd) : '',
  listItemEventClass: styles.rowEvent,
  listItemEventInnerClass: styles.eventInner,
  moreLinkClass: styles.moreLink,
  rowMoreLinkClass: styles.rowMoreLink,
  navLinkClass: styles.navLink,
  highlightClass: styles.highlight,
  popoverClass: styles.popover,
};
