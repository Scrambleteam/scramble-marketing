"use client";

// Invite and set-password links that land on the homepage (dashboard invites
// use the Site URL, and so does any link whose redirect isn't allow-listed)
// are passed on to the accept-invite page, tokens and all.
import { useEffect } from "react";
import { ACCEPT_INVITE_PATH, hasAuthResult } from "@/lib/invite-links";

export default function AuthLinkForwarder() {
  useEffect(() => {
    const { hash, search } = window.location;
    if (hasAuthResult(hash, search)) window.location.replace(`${ACCEPT_INVITE_PATH}${search}${hash}`);
  }, []);
  return null;
}
