import toast from "react-hot-toast";
import { PUBLIC_LINKS_PAGE } from "./publicLinks";
import { shareUrl } from "./shareUrl";

export async function shareInviteTarget(url: string, text: string): Promise<void> {
  const outcome = await shareUrl({ title: "EchoToo", text, url });
  if (outcome === "clipboard") toast.success("Link copied to clipboard!");
}

export async function copyInviteLink(): Promise<void> {
  try {
    await navigator.clipboard.writeText(PUBLIC_LINKS_PAGE.url);
    toast.success("Link copied to clipboard!");
  } catch {
    const outcome = await shareUrl({
      title: "EchoToo",
      text: "Come see what's happening nearby.",
      url: PUBLIC_LINKS_PAGE.url,
    });
    if (outcome === "clipboard") toast.success("Link copied to clipboard!");
    else if (outcome !== "shared") toast.error("Couldn't copy that link.");
  }
}
