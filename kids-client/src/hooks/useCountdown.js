import { useEffect, useState } from "react";

const left = (until) => Math.max(0, Math.ceil((until - Date.now()) / 1000));

/* Seconds remaining until a timestamp (ms). */
export const useCountdown = (until) => {
  const [seconds, setSeconds] = useState(() => left(until));

  useEffect(() => {
    setSeconds(left(until));
    if (!left(until)) return undefined;
    const timer = setInterval(() => {
      setSeconds(left(until));
      if (!left(until)) clearInterval(timer);
    }, 500);
    return () => clearInterval(timer);
  }, [until]);

  return seconds;
};

export const clock = (s) => (s >= 3600 ? `${Math.ceil(s / 3600)} h` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
