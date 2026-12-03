import PolicyPage from "./PolicyPage";
import PolicyPageLayout from "../../components/policy/PolicyPageLayout";

/** Pure policy document — shared by the live page and build-time prerender. */
export function PrivacyPolicyDocument() {
  return (
      <PolicyPage
        title="Privacy Policy"
        intro="This page describes how EchoToo collects, uses, and protects your personal information."
      >
        {/* POLICY CONTENT START */}

        <p>Last updated: September 27, 2026</p>

        <p>
          EchoToo is a social discovery platform for finding and sharing
          real-world experiences, hangouts, events, and itineraries. It also
          includes optional features that help people connect around plans
          (such as Duo and Group Up), message after they connect, and share
          photos or videos. This Privacy Policy explains what information we
          collect, how we use it, how it is stored, and what choices you have
          when using EchoToo.
        </p>

        <h3>1. Introduction</h3>
        <p>
          By using EchoToo, you agree to the practices described in this Privacy
          Policy. If you do not agree, please do not use the platform.
        </p>
        <p>EchoToo is designed for users who are at least 13 years old.</p>

        <h3>2. Information We Collect</h3>

        <h3>Account Information</h3>
        <p>
          When you create or use an EchoToo account, we may collect basic
          account information such as your name, email address, login method,
          and profile details.
        </p>

        <h3>Profile Information</h3>
        <p>
          We may store information you choose to add to your profile, such as
          your username, bio, profile image, and other public-facing details.
        </p>

        <h3>Optional Private Profile Details</h3>
        <p>
          You may optionally provide a date of birth and gender (including
          &quot;prefer not to say&quot;). These details are treated as private
          profile metadata. They are not required to use EchoToo, and they are
          not part of the public profile shown to other users the way username,
          bio, or profile photos are.
        </p>

        <h3>User Content</h3>
        <p>
          We collect and store the content you create on EchoToo, including:
        </p>
        <ul>
          <li>posts</li>
          <li>comments</li>
          <li>images you upload</li>
          <li>videos you upload</li>
          <li>activity lists and itineraries</li>
          <li>
            location-related information you include in a post or activity
          </li>
        </ul>

        <h3>Messages and Conversations</h3>
        <p>
          When you use messaging features, we store the messages and related
          conversation data needed to deliver direct messages and group chats,
          including message content, participants, timestamps, and request or
          inbox state (for example, pending connect requests).
        </p>

        <h3>Duo, Group Up, and Connection Activity</h3>
        <p>
          If you use Duo, Group Up, or related People features, we may store
          information such as your interest in a plan or place, notes you add,
          join or leave actions, connect or group requests, matches or
          acceptances, and membership in a group chat tied to that plan.
        </p>

        <h3>Location Information You Provide</h3>
        <p>
          EchoToo does not require precise device location to create content.
          However, you may choose to provide location-related information in
          your posts or activities, such as:
        </p>
        <ul>
          <li>a place name or written address</li>
          <li>a Google Maps or similar location link</li>
          <li>optional map-selected location details you choose to submit</li>
        </ul>
        <p>
          If you allow location permission on your device, EchoToo may use it
          to help with map-related features you choose to use. We do not claim
          continuous background tracking as a core product feature.
        </p>

        <h3>Device Permissions You Choose to Allow</h3>
        <p>
          Depending on the features you use, the app may request optional
          device permissions such as camera and microphone (for photos or
          videos), notifications (for invites, messages, and updates), photo
          library access, and location (for map help). You can deny or later
          change these permissions in your device settings.
        </p>

        <h3>Social Activity</h3>
        <p>
          We may store information related to how you use the platform,
          including follower relationships, likes, blocks, and in-app
          notifications.
        </p>

        <h3>Reports and Support Requests</h3>
        <p>
          If you report a user, post, message, or other content, or contact
          support, we may collect the information you send to us, including the
          reason for the report and any related details.
        </p>

        <h3>3. How We Use Information</h3>
        <p>We use the information we collect to:</p>
        <ul>
          <li>create and manage your account</li>
          <li>display your profile and content within the platform</li>
          <li>
            enable social features such as posting, commenting, following,
            notifications, Duo, Group Up, messaging, and media sharing
          </li>
          <li>deliver and maintain direct messages and group conversations</li>
          <li>review reports and respond to safety or moderation issues</li>
          <li>maintain, secure, and improve the platform</li>
          <li>respond to support requests and account-related issues</li>
        </ul>

        <h3>4. User-Generated Content</h3>
        <p>
          EchoToo is a user-generated content platform. Content you choose to
          post, including your profile information, posts, comments, images,
          videos, messages, and activity details, may be visible to other users
          depending on how the platform works at the time (for example, public
          posts versus private messages).
        </p>
        <p>
          Please do not share sensitive personal information in public content
          or in content you would not want others to see.
        </p>

        <h3>5. Data Storage and Security</h3>
        <p>
          EchoToo uses third-party infrastructure and backend services to
          operate the platform, including account services, database storage,
          and media storage.
        </p>
        <p>
          We take reasonable steps to protect information from unauthorized
          access, loss, misuse, or alteration. However, no platform or method of
          transmission over the internet is completely secure, and we cannot
          guarantee absolute security.
        </p>

        <h3>6. Data Sharing</h3>
        <p>We do not sell your personal information.</p>
        <p>We may share information in the following situations:</p>
        <ul>
          <li>
            with service providers and infrastructure providers that help us
            operate EchoToo
          </li>
          <li>
            when content is shared within the platform as part of normal app
            functionality (including with people you message or connect with)
          </li>
          <li>
            when required by law, regulation, legal process, or valid government
            request
          </li>
          <li>
            when necessary to protect the rights, safety, or integrity of
            EchoToo, our users, or others
          </li>
        </ul>

        <h3>7. Reporting, Safety, and Moderation</h3>
        <p>
          EchoToo allows users to report posts, user accounts, and other
          concerning behavior or content available through in-app tools. Report
          information may be reviewed by the EchoToo team for moderation,
          safety, and enforcement purposes.
        </p>
        <p>
          We may review reported content and take action when needed, including
          removing content or restricting accounts that violate our rules.
        </p>

        <h3>8. Data Retention</h3>
        <p>
          We keep information for as long as it is reasonably necessary to
          operate the platform, comply with legal obligations, resolve disputes,
          enforce our policies, and maintain safety and moderation records.
        </p>
        <p>
          User content may remain stored unless it is removed by the user,
          removed through moderation, or deleted as part of a future account or
          data management process.
        </p>

        <h3>9. Account Deletion</h3>
        <p>
          EchoToo provides an account deletion option in the app. When you
          confirm deletion, EchoToo processes your request to remove your
          account access. As part of that flow, your profile and your posts are
          removed from EchoToo under the ordinary operation of the service, so
          they should no longer appear in the app to you or others.
        </p>
        <p>
          Some limited information may still be retained where required or
          reasonably necessary for legal, safety, fraud-prevention,
          abuse-prevention, or operational reasons (for example, backups,
          short-term logs, or records we must keep to comply with law or
          protect users). We do not claim that every possible copy of every
          record is permanently erased from every system or location
          immediately.
        </p>
        <p>
          If you have questions about your data or want to request additional
          help, contact us at{" "}
          <a href="mailto:support@echotoo.com">support@echotoo.com</a>.
        </p>

        <h3>10. Children&apos;s Privacy</h3>
        <p>
          EchoToo is not directed to children under 13, and users must be at
          least 13 years old to use the platform.
        </p>
        <p>
          We do not knowingly allow children under 13 to use EchoToo. If we
          become aware that an account belongs to a child under 13, we may
          remove the account or take other appropriate action.
        </p>

        <h3>11. International Use</h3>
        <p>
          EchoToo may be accessed from different locations. By using the
          platform, you understand that your information may be processed and
          stored in systems or services that may operate outside your immediate
          country or region.
        </p>

        <h3>12. Your Choices</h3>
        <p>
          You may choose not to provide certain information, including optional
          birthday or gender details, but some features of EchoToo may not
          function properly without other required account information.
        </p>
        <p>
          You may also contact us if you need help related to your account,
          reports, or privacy questions.
        </p>

        <h3>13. Changes to This Policy</h3>
        <p>
          We may update this Privacy Policy from time to time. When we do, we
          will post the updated version on this page and update the effective
          date above. Continued use of EchoToo after changes means you accept
          the updated policy.
        </p>

        <h3>14. Contact Information</h3>
        <p>
          If you have questions about this Privacy Policy or your information,
          please contact us at{" "}
          <a href="mailto:support@echotoo.com">support@echotoo.com</a>.
        </p>
        {/* POLICY CONTENT END */}
      </PolicyPage>
  );
}

export default function PrivacyPage() {
  return (
    <PolicyPageLayout>
      <PrivacyPolicyDocument />
    </PolicyPageLayout>
  );
}
