import PolicyPage from "./PolicyPage";
import PolicyPageLayout from "../../components/policy/PolicyPageLayout";

/** Pure policy document — shared by the live page and build-time prerender. */
export function TermsPolicyDocument() {
  return (
      <PolicyPage
        title="Terms of Service"
        intro="These terms explain the rules for using EchoToo."
      >
        {/* POLICY CONTENT START */}
        <p>Last updated: December 18, 2026</p>

        <p>
          These Terms of Service govern your use of EchoToo. By creating an
          account, accessing, or using EchoToo, you agree to follow these terms.
          If you do not agree, please do not use the platform.
        </p>

        <h3>User-generated content, zero tolerance, and safety</h3>
        <p>
          EchoToo has zero tolerance for objectionable content, abusive behavior,
          harassment, hate speech, threats, sexual exploitation, and other
          unsafe content. You can report posts and user accounts from inside the
          app. EchoToo reviews objectionable content reports within 24 hours, to
          the extent reasonably practicable. EchoToo may remove content and
          suspend or eject users who violate these Terms, the Community
          Guidelines, or applicable law. You may block abusive users from their
          profile in the app.
        </p>

        <h3>1. About EchoToo</h3>
        <p>
          EchoToo is a social discovery platform that helps users find and share
          real-world experiences, hangouts, events, and itineraries. It is
          operated by an individual developer in Ethiopia. Users may create
          posts, upload images and videos, comment, follow other users, and
          interact with content shared on the platform. EchoToo does not
          display advertisements.
        </p>
        <p>
          EchoToo also offers optional connection features such as Duo and Group
          Up, which let people express interest in meeting around a specific
          plan or place, send or accept connection requests, and message after
          they connect. Messaging may include direct messages and group chats
          related to those plans.
        </p>
        <p>
          You can discover posts, events, and people around a city you select
          or a foreground location you allow while using the app. EchoToo does
          not track your location continuously in the background. You may
          choose to show a city and country on your profile. That display is
          off unless you turn it on, and it is a label you chose, not a
          statement of where you are. A post or event may be tied to a city so
          it can be found there, including in other countries when that
          discovery and publishing is available. EchoToo does not guarantee
          that content or discovery is available in every city.
        </p>

        <h3>2. Eligibility</h3>
        <p>
          You must be at least 13 years old to use EchoToo. By using the
          platform, you confirm that you meet this minimum age requirement and
          that you are legally allowed to use the service under applicable law.
        </p>

        <h3>3. User Accounts</h3>
        <p>
          You are responsible for the account you create and for activity that
          happens under your account. You agree to provide accurate information
          and keep your login credentials secure.
        </p>
        <p>
          You may not impersonate another person, mislead others about your
          identity, or create accounts for abusive, fraudulent, or harmful
          purposes.
        </p>

        <h3>4. Acceptable Use</h3>
        <p>You agree to use EchoToo responsibly and lawfully.</p>
        <p>You may not use EchoToo to:</p>
        <ul>
          <li>harass, bully, or threaten other people</li>
          <li>post hate speech or discriminatory content</li>
          <li>promote violence or illegal activity</li>
          <li>share scams, fraud, or deceptive content</li>
          <li>impersonate individuals, organizations, or businesses</li>
          <li>post sexually exploitative content</li>
          <li>
            post or promote child sexual abuse material or grooming behavior
          </li>
          <li>upload spam or manipulate engagement</li>
          <li>
            scrape data, automate abuse, or interfere with platform operations
          </li>
          <li>
            use Duo, Group Up, messaging, or People features to stalk, pressure,
            exploit, or endanger others
          </li>
        </ul>

        <h3>5. User Content</h3>
        <p>
          You are responsible for the content you post on EchoToo, including
          posts, comments, images, videos, messages, activity details, and
          location-related information. You are also responsible for the city
          you attach to a post or event. EchoToo does not verify that you are
          at that place.
        </p>
        <p>
          You retain ownership of the content you create. However, by posting
          content on EchoToo, you grant EchoToo a non-exclusive, worldwide,
          royalty-free license to host, store, display, reproduce, and
          distribute that content as needed to operate and provide the platform.
        </p>
        <p>
          You represent that you have the right to post the content you share
          and that your content does not violate any law or the rights of
          others.
        </p>

        <h3>6. Public Content, Messaging, and Real-World Activities</h3>
        <p>
          EchoToo is focused on real-world discovery. Content on the platform
          may refer to places, events, and meetups submitted by users. Duo and
          Group Up are user-initiated ways to express interest in connecting
          around a plan; EchoToo does not arrange or supervise offline meetings.
        </p>
        <p>
          EchoToo does not organize, verify, endorse, or guarantee user-posted
          events, gatherings, itineraries, or location information. Users are
          responsible for verifying the accuracy, safety, and suitability of
          activities for themselves.
        </p>
        <p>
          If you choose to attend a meetup, gathering, or event discovered
          through EchoToo, or to meet someone you connected with through Duo,
          Group Up, or messaging, you do so at your own discretion and risk.
          EchoToo is not a party to those offline interactions.
        </p>

        <h3>7. Safety Expectations</h3>
        <p>
          When using EchoToo, you agree to act responsibly and use good
          judgment.
        </p>
        <p>We encourage users to:</p>
        <ul>
          <li>meet in public places when appropriate</li>
          <li>verify event details independently</li>
          <li>avoid sharing overly sensitive personal information</li>
          <li>use block and report tools when needed</li>
          <li>report suspicious, abusive, or unsafe behavior</li>
        </ul>

        <h3>8. Reporting and Enforcement</h3>
        <p>
          EchoToo allows users to report posts and user accounts from inside the
          app. Reports are reviewed by the EchoToo team; we aim to review reports
          of objectionable content within 24 hours, to the extent reasonably
          practicable. We may review reported content and take action when
          appropriate.
        </p>
        <p>Enforcement actions may include:</p>
        <ul>
          <li>content removal</li>
          <li>warnings</li>
          <li>temporary restrictions</li>
          <li>account suspension</li>
          <li>permanent account removal</li>
        </ul>
        <p>
          We may take action for violations of these terms, our community rules,
          safety concerns, or applicable law.
        </p>

        <h3>9. Account Deletion and Termination</h3>
        <p>
          EchoToo provides an in-app account deletion option. When you confirm
          deletion, EchoToo processes your request to remove your account
          access. As part of that flow, your profile, your public profile
          city, your posts, and your private discovery and profile-location
          preferences are removed with your account, so they should no longer
          appear in the app to you or others.
        </p>
        <p>
          A discovery place saved only on a device, including a guest
          preference, can remain on that device after the account is deleted.
          EchoToo has not set a fixed period for other records it still needs
          to keep.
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
          We may also suspend or terminate accounts that violate these terms or
          create risk for the platform or other users.
        </p>

        <h3>10. Platform Availability</h3>
        <p>
          We may update, modify, suspend, or discontinue any part of EchoToo at
          any time, with or without notice. We are not liable if any feature
          becomes unavailable, is changed, or is removed.
        </p>

        <h3>11. Third-Party Services</h3>
        <p>
          EchoToo may rely on third-party services and infrastructure to provide
          login, storage, media handling, notifications, and other platform
          functionality. Google or Apple handles its own sign-in. A map search
          or map link you open may use Google Maps. Your use of some features
          may also involve other third-party tools or links.
        </p>
        <p>
          We are not responsible for third-party services, websites, or content
          beyond our control.
        </p>

        <h3>12. Disclaimers</h3>
        <p>
          EchoToo is provided on an “as is” and “as available” basis. We do not
          guarantee that the platform will always be secure, error-free, or
          uninterrupted.
        </p>
        <p>
          We also do not guarantee the accuracy, reliability, legality, or
          safety of content posted by users.
        </p>

        <h3>13. Limitation of Liability</h3>
        <p>
          To the fullest extent allowed by law, EchoToo and its operators will
          not be liable for indirect, incidental, special, consequential, or
          punitive damages, or for loss of data, profits, opportunities, or
          goodwill arising from your use of the platform.
        </p>
        <p>
          This includes issues related to user content, user conduct, events,
          meetups, messaging, Duo or Group Up connections, or third-party
          services.
        </p>

        <h3>14. Changes to These Terms</h3>
        <p>
          We may update these Terms of Service from time to time. When we do, we
          will post the revised version on this page and update the effective
          date above. Continued use of EchoToo after changes means you accept
          the updated terms.
        </p>

        <h3>15. Contact</h3>
        <p>
          If you have questions about these Terms of Service, please contact us
          at <a href="mailto:support@echotoo.com">support@echotoo.com</a>.
        </p>
        {/* POLICY CONTENT END */}
      </PolicyPage>
  );
}

export default function TermsPage() {
  return (
    <PolicyPageLayout>
      <TermsPolicyDocument />
    </PolicyPageLayout>
  );
}
