# Going live: setup steps

You need: Microsoft 365 administrator access, a payment card for Supabase, and this folder. Use company-owned accounts, not personal ones. Menu names can change slightly over time.

Keep a private note of these values as you go. Treat the client secret like a password: never email it or put it in `config.js`.

| Value | Comes from |
|---|---|
| Project URL and publishable key | Step 1 |
| App address | Step 2 |
| Client ID, tenant ID, client secret | Step 3 |
| Site ID and drive ID | Step 5 |

## 1. Create the database (Supabase)

1. Sign up at supabase.com, create an organization, and choose the Pro plan so you get daily backups.
2. Create a project. For the region, choose Canada (Central) if you want records stored in Canada.
3. Open **SQL Editor**, paste all of `supabase/1_schema.sql`, and select **Run**.
4. Open `supabase/2_starter_data.sql`. On the last line, replace the sample name and email with your own Microsoft work email. Paste it in a new query and run it.
5. In the project settings, copy the **Project URL** and the **publishable key**.

## 2. Put the app online (Cloudflare)

1. Sign up at cloudflare.com and open **Workers & Pages**.
2. Create an application using drag and drop, name it, and drag in the `app` folder.
3. Copy the address it gives you, such as `https://dispatch-check.pages.dev`. For now it shows the test version.

## 3. Register the app with Microsoft

1. Go to entra.microsoft.com, then **App registrations > New registration**.
2. Name it `Dispatch Check`. Choose accounts in **this organizational directory only**.
3. Under Redirect URI choose **Web** and enter `https://YOUR-PROJECT.supabase.co/auth/v1/callback`, using your own Project URL.
4. From the overview page, copy the **Application (client) ID** and **Directory (tenant) ID**.
5. Under **Certificates & secrets**, create a client secret. Copy its **Value** straight away, because it is shown only once.
6. Put a reminder in your calendar two weeks before the secret expires. When it expires, both login and photos stop working.
7. Under **Token configuration**, add the optional claim **email** for the **ID** token.
8. Under **API permissions**, add **Microsoft Graph > Application permissions > Sites.Selected**, then select **Grant admin consent**. By itself this gives access to no sites. Step 5 opens exactly one.

## 4. Turn on Microsoft login

In Supabase, open **Authentication**.

1. Under the sign-in providers, turn on **Azure**. Enter the client ID, the client secret, and this tenant URL: `https://login.microsoftonline.com/YOUR-TENANT-ID`. The tenant URL is what limits login to your company.
2. Turn **off** the Email provider.
3. Under **URL Configuration**, set the Site URL to your app address. Add the same address with a `/` on the end to the redirect URLs.

## 5. Create the photo library (SharePoint)

1. Create a new SharePoint **communication site** called `Shipping Inspections`, used only for this. Give staff who need to browse photos **Visitor** (read-only) access.
2. Open Graph Explorer at developer.microsoft.com/graph/graph-explorer and sign in as administrator. Under **Modify permissions**, consent to `Sites.FullControl.All`. This is only for the next three requests.
3. Run a **GET** and copy the `id` (your site ID):
   `https://graph.microsoft.com/v1.0/sites/YOURCOMPANY.sharepoint.com:/sites/ShippingInspections`
4. Run a **POST** to `https://graph.microsoft.com/v1.0/sites/SITE-ID/permissions` with this body:

```json
{
  "roles": ["write"],
  "grantedToIdentities": [
    { "application": { "id": "YOUR-CLIENT-ID", "displayName": "Dispatch Check" } }
  ]
}
```

5. Run a **GET** to `https://graph.microsoft.com/v1.0/sites/SITE-ID/drives` and copy the `id` of the **Documents** library (your drive ID).
6. Remove the consent you gave Graph Explorer: in Entra, open **Enterprise applications > Graph Explorer > Permissions** and revoke it.

## 6. Connect photos

1. In Supabase, open **Edge Functions**, choose to deploy a new function in the editor, and name it exactly `photos`.
2. Replace the sample code with all of `supabase/photos/index.ts`, and deploy.
3. In the function's settings, turn **off** the "Verify JWT" option. The function checks each person's login and role itself.
4. Under Edge Function **Secrets**, add:

| Name | Value |
|---|---|
| `MS_TENANT_ID` | Tenant ID |
| `MS_CLIENT_ID` | Client ID |
| `MS_CLIENT_SECRET` | Client secret value |
| `MS_DRIVE_ID` | Drive ID |
| `ALLOWED_ORIGIN` | App address, with no `/` on the end |

## 7. Switch the app to live

1. Open `app/js/config.js` in a text editor. Fill in the Project URL and the publishable key.
2. In Cloudflare, create a new deployment and drag in the `app` folder again.
3. Open the app address. It should now show **Sign in with Microsoft**, and the test banner should be gone.
4. Sign in, open **Admin**, and add each shipper and manager with their Microsoft work email.

## 8. Check it before real use

- [ ] A shipper on your list can sign in.
- [ ] A colleague who is not on the list is refused.
- [ ] A photo added in the app appears in the SharePoint library, in the right project and unit folder.
- [ ] A shipper cannot approve an exception. A manager can.
- [ ] After **Switch user**, the next person is asked for their password.
- [ ] **Admin > Download backup** saves a file.

Create a project called `TEST` for these checks and archive it afterwards.

## If something does not work

| What you see | Likely cause |
|---|---|
| "is not on the user list" | The email in Admin differs from the Microsoft one. Copy the address shown in the message. |
| Login returns to the wrong page | The app address is missing from the redirect URLs in step 4. |
| "The photo service did not respond" | The function is not named `photos`, or `ALLOWED_ORIGIN` does not match the app address. |
| "Could not connect to SharePoint" | The client secret is wrong or has expired. |
| "SharePoint did not accept the request" | The site permission in step 5 or the drive ID is wrong. |

Supabase keeps detailed messages under **Edge Functions > photos > Logs**.

## Where your data is and who can reach it

- **Records and signatures:** your Supabase project, in the region you chose. People see them only if they are active on the user list.
- **Photos:** your SharePoint site. The app can also open them for anyone on the user list.
- **Account owners:** whoever administers Supabase, Cloudflare or Microsoft 365 can reach the data behind the app. Keep that to two people, with two-step login turned on.
- **Backup:** the Pro plan keeps daily database backups for seven days. Also use **Admin > Download backup** weekly during the pilot and save the file in SharePoint. That file has no photos in it, because they are already in SharePoint. It is a full copy of your records, but restoring from it needs a developer.

## Before full production

1. Practise restoring a backup.
2. Have your IT provider or developer review the security settings.
3. Name someone responsible for support, and for renewing the client secret.
4. Decide how long records and photos must be kept.
5. Use your own web address, such as `shipping.yourcompany.com`.
