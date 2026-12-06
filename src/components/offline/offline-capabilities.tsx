import { CircleCheck, Wifi } from "lucide-react";
import { Card, CardTitle } from "@/components/ui/card";

const OFFLINE = [
  "Lessons you downloaded",
  "The review round you downloaded",
  "Continuing where you stopped after a reload, including unfinished writing",
  "Saving your results here until they sync",
  "Looking up and searching the characters of your downloaded lessons",
];

const ONLINE = [
  "Starting a new review round (the server picks what is due)",
  "Practice checks (the server chooses and marks the questions)",
  "Pronunciation, the full character library and word lists",
  "Your progress, XP and schedule (they update when results sync)",
];

/** What works without a connection, and what doesn't (D-108). Static and exact on purpose. */
export function OfflineCapabilities() {
  return (
    <Card className="flex flex-col gap-3 p-4">
      <CardTitle className="text-base">What works offline</CardTitle>
      <ul className="flex flex-col gap-1 text-sm">
        {OFFLINE.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <CircleCheck className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
            {item}
          </li>
        ))}
      </ul>
      <p className="text-sm font-bold">Needs a connection</p>
      <ul className="flex flex-col gap-1 text-sm">
        {ONLINE.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <Wifi className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
            {item}
          </li>
        ))}
      </ul>
    </Card>
  );
}
