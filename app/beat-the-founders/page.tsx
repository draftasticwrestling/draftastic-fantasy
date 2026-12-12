import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BeatTheFoundersPublicView } from "@/app/beat-the-founders/BeatTheFoundersPublicView";
import "@/app/beat-the-founders/public.css";
import { loadBeatTheFoundersPublicBoard, pickFoundersWeek } from "@/lib/beatTheFoundersPublic";

export const metadata: Metadata = {
  title: "Beat the Founders",
  description:
    "Public standings, weekly matchups, and rosters for the Beat the Founders fantasy wrestling contest.",
};

export default async function BeatTheFoundersPublicPage({
  searchParams,
}: {
  searchParams?: Promise<{ week?: string }>;
}) {
  const board = await loadBeatTheFoundersPublicBoard();
  if (!board) notFound();

  const requested = (await searchParams)?.week ?? null;
  const weekStart = pickFoundersWeek(
    board.weeks.map((week) => week.weekStart),
    requested,
    board.currentWeekStart
  );
  const week = board.weeks.find((item) => item.weekStart === weekStart) ?? null;

  return <BeatTheFoundersPublicView board={board} week={week} />;
}
