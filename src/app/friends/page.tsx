import { redirect } from "next/navigation";

/** The redesign has no Friends page; old links land on Groups. */
export default function FriendsPage() {
  redirect("/groups");
}
