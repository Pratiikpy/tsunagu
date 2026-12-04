import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import Link from "next/link";
import { SignOut } from "./SignOut";

export const metadata: Metadata = { title: "Your page" };

export default async function HomePage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  return (
    <div className="phone">
      <main className="body">
        <h1 className="title">tsunagu/{user.handle}</h1>
        <div className="card">
          <span className="label">Your link is yours</span>
          <p className="lead">Next, set up your pocket so people can pay you.</p>
        </div>
        <Link href="/pocket" className="btn">Set up my pocket</Link>
        <SignOut />
      </main>
    </div>
  );
}
