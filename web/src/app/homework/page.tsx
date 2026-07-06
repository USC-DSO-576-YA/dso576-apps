import { redirect } from "next/navigation";

// /homework — alias for /hw (plan §3 / decision record: "/hw (alias /homework)").
export default function HomeworkAlias() {
  redirect("/hw");
}
