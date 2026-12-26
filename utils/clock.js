import { Time } from '@zos/sensor';
import { buildNowContextFromDate, buildNowContextFromParts, } from '../shared/time-utils';
export function getNowContext() {
    try {
        const time = new Time();
        const utcMs = time.getTime();
        const year = time.getFullYear();
        const month = time.getMonth(); // 1..12 in Zepp OS Time
        const day = time.getDate(); // 1..31
        const hours = time.getHours();
        const minutes = time.getMinutes();
        const seconds = time.getSeconds();
        if (typeof utcMs === 'number' &&
            utcMs > 0 &&
            typeof year === 'number' &&
            year >= 2020) {
            return buildNowContextFromParts({
                utcMs,
                year,
                month,
                day,
                hours,
                minutes,
                seconds,
            });
        }
    }
    catch (_) { }
    return buildNowContextFromDate(new Date());
}
export function is24HourClock(_timeFormat) {
    return true;
}
