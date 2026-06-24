import { notFound } from "next/navigation";
import { Pathway } from "@/components/Pathway";
import { isOS, OS_LIST, OS_LABEL } from "@/content/site";

export function generateStaticParams() {
  return OS_LIST.map((os) => ({ os }));
}

export async function generateMetadata({ params }: { params: Promise<{ os: string }> }) {
  const { os } = await params;
  if (!isOS(os)) return { title: "Setup · DSO-576" };
  return { title: `${OS_LABEL[os]} setup · DSO-576` };
}

export default async function SetupPage({ params }: { params: Promise<{ os: string }> }) {
  const { os } = await params;
  if (!isOS(os)) notFound();
  return <Pathway os={os} />;
}
