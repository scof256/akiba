import { Trust } from "./Promo";
import { Cards, Form } from "./Shared";
export default function Account({
  view,
  user,
  profile,
  rows,
  referrer,
  following,
  mail,
}) {
  if (view === "password")
    return (
      <>
        <h1>Account security</h1>
        <section className="panel pad">
          <p>Signed in as {user.email} through WorkOS.</p>
          <p>
            To reset a password, sign out and choose “Forgot password” on the
            WorkOS sign-in page.
          </p>
          <Form action="logout" label="Sign out" />
          <a href="/settings/advanced">Manage other devices</a>
        </section>
      </>
    );
  if (view === "advanced")
    return (
      <>
        <h1>Advanced settings</h1>
        <Form
          action="revoke"
          className="panel pad"
          label="Sign out other devices"
        >
          {rows.length} active sessions
        </Form>
      </>
    );
  if (view === "creator")
    return (
      <>
        <h1>{profile.name || "Creator"}</h1>
        <Trust item={profile} />
        <p>{profile.bio}</p>
        <div className="bar">
          {profile.website && <a href={profile.website}>Website</a>}
          {profile.social && <a href={profile.social}>Social profile</a>}
          {user?.id !== profile.id && (
            <Form
              action="follow"
              fields={{ id: profile.id, remove: following ? "1" : "" }}
              label={following ? "Unfollow" : "Follow"}
            >
              {mail && !following && (
                <label>
                  <input type="checkbox" name="optIn" />
                  Receive email updates from this creator
                </label>
              )}
            </Form>
          )}
        </div>
        <Cards rows={rows} referrer={referrer} />
      </>
    );
  return (
    <>
      <h1>{view === "profile" ? "Profile" : "Settings"}</h1>
      <p>
        {user.email} · <a href={"/creator/" + user.id}>View profile</a>
      </p>
      <Form className="panel pad" action="profile" label="Save changes">
        <label>
          Display name
          <input name="name" defaultValue={profile.name || ""} />
        </label>
        <label>
          Bio
          <textarea name="bio" defaultValue={profile.bio || ""} />
        </label>
        <label>
          Website
          <input
            type="url"
            name="website"
            defaultValue={profile.website || ""}
          />
        </label>
        <label>
          Social profile
          <input type="url" name="social" defaultValue={profile.social || ""} />
        </label>
      </Form>
    </>
  );
}
