import { useEffect, useState } from "react";

const secondsLeft = (until) => Math.max(0, Math.ceil((until - Date.now()) / 1000));

/* Seconds remaining until a timestamp (ms). */
export const useCountdown = (until) => {
  const [seconds, setSeconds] = useState(() => secondsLeft(until));

  useEffect(() => {
    setSeconds(secondsLeft(until));
    if (!secondsLeft(until)) return undefined;
    const timer = setInterval(() => {
      setSeconds(secondsLeft(until));
      if (!secondsLeft(until)) clearInterval(timer);
    }, 500);
    return () => clearInterval(timer);
  }, [until]);

  return seconds;
};

export const clock = (s) =>
  s >= 3600 ? `${Math.ceil(s / 3600)} h` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
