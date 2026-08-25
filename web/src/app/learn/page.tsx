import { redirect } from "next/navigation";

// /learn opens the first interactive Python page in the current module.
export default function LearnLanding() {
  redirect("/learn/1/1-4-values");
}
