import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";

export default async function Root() {
  redirect((await currentUser()) ? "/home" : "/start");
}
