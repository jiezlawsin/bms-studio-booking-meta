import { PublicPage, contactEmail } from "@/components/PublicPage";

export const dynamic = "force-dynamic";
export const metadata = { title: "Privacy policy · ANINAG STUDIO" };

export default function PrivacyPage() {
  const email = contactEmail();
  return (
    <PublicPage title="Privacy policy: Facebook and Instagram messages" updated="3 December 2026">
      <p>
        This policy explains how ANINAG STUDIO handles information when you message our Facebook Page or Instagram account.
        Our staff read and answer these messages in an internal tool connected to Meta&apos;s Messenger and Instagram APIs.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>The messages you send us and our replies, including photos, videos, files and stickers you share.</li>
        <li>Your name, profile picture and, on Instagram, your username, as provided by Meta.</li>
        <li>The ID Meta assigns to you for conversations with our Page or account.</li>
        <li>If you reached us through one of our ads or links, the ad or link details Meta shares with us.</li>
        <li>An email address or phone number only if you give it to us in the chat and our staff link it to your booking.</li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To answer your questions and manage your bookings and payments with us.</li>
        <li>To make sure every message gets a timely reply, and to see which staff member handled it.</li>
        <li>To understand which of our ads lead to inquiries and bookings. We use totals, never to profile you.</li>
      </ul>
      <p>We do not sell your information or use it for anything unrelated to your inquiries and bookings with us.</p>

      <h2>Who can see it</h2>
      <ul>
        <li>ANINAG STUDIO staff who handle customer messages, each with a personal login.</li>
        <li>Meta, which delivers the messages (see Meta&apos;s own privacy policy).</li>
        <li>Our hosting providers, Vercel and Supabase, which store the data for us under their security terms.</li>
      </ul>

      <h2>How long we keep it</h2>
      <p>
        Message text, photos and other attachments are deleted after 90 days. Records without message content, such as response
        times, the tags our staff add and links between a conversation and a booking, are kept for our business reports. Booking and
        payment records follow our booking terms.
      </p>

      <h2>Deleting your data</h2>
      <p>
        You can ask us to delete your messages and profile information at any time. See our <a className="underline" href="/data-deletion">data deletion instructions</a>.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about this policy: message our Facebook Page or Instagram account
        {email ? (
          <>
            , or email <a className="underline" href={`mailto:${email}`}>{email}</a>
          </>
        ) : null}
        .
      </p>
    </PublicPage>
  );
}
