import { notFound } from "next/navigation";
import { Pathway } from "@/components/setup/Pathway";
import { isOS, OS_LIST, OS_LABEL } from "@/content/site";

// /setup/[os] — the guided per-OS setup pathway. Public; the account step
// inside Stage 5 is a sign-in (accounts are pre-assigned) plus cloning the
// shared course repo.

export function generateStaticParams() {
  return OS_LIST.map((os) => ({ os }));
}

export async function generateMetadata({ params }: { params: Promise<{ os: string }> }) {
  const { os } = await params;
  if (!isOS(os)) return { title: "Setup · USC DSO 576" };
  return { title: `${OS_LABEL[os]} setup · USC DSO 576` };
}

export default async function SetupPage({ params }: { params: Promise<{ os: string }> }) {
  const { os } = await params;
  if (!isOS(os)) notFound();
  return (
    <div className="setup-area">
      <Pathway os={os} />
    </div>
  );
}
