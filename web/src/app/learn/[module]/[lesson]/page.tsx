import { notFound, redirect } from "next/navigation";
import LearnView from "@/components/learn/LearnView";
import { isLessonSlug, LESSONS } from "@/content/learn";

export function generateStaticParams() {
  return LESSONS.map((lesson) => ({ module: "1", lesson: lesson.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ module: string; lesson: string }>;
}) {
  const { lesson } = await params;
  const info = LESSONS.find((item) => item.slug === lesson);
  return { title: `${info ? `${info.number} ${info.title}` : "Python lab"} · USC DSO 576` };
}

export default async function LearnLessonPage({
  params,
}: {
  params: Promise<{ module: string; lesson: string }>;
}) {
  const { module, lesson } = await params;
  // Keep old prototype URLs useful while the lesson was split into smaller pages.
  if (module === "1" && lesson === "1-4") redirect("/learn/1/1-4-values");
  if (module === "1" && lesson === "1-5") redirect("/learn/1/1-5-functions");
  if (module !== "1" || !isLessonSlug(lesson)) notFound();
  return <LearnView activeLesson={lesson} />;
}
