import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { editorFor } from "./editorFor";

export const metadata: Metadata = { title: "Edit block" };

export default async function EditBlockPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const editor = await editorFor(user, (await params).id);
  if (!editor) notFound();
  return editor;
}
