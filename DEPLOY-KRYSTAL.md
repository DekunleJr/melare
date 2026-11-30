# Deploying to Krystal (cPanel shared hosting)

The site is built on your computer, uploaded as `deploy.zip` and run by cPanel's **Setup Node.js App**. Amethyst allows one website; Ruby gives more memory and disk space.

The package has been tested on a Windows computer with an empty database, using the Windows image library. **It has not yet been run on Krystal.**

## 1. Create the database (cPanel)

1. Open **MySQL Databases** and create a database, for example `melare`.
2. Create a user. Use a long password made of **letters and numbers only**, so it needs no encoding in the address.
3. Add the user to the database with **All Privileges**.

cPanel adds your account name to both, for example `abc123_melare`. Leave the database empty.

## 2. Build the package (your computer)

1. Create `.env.production.local` in the project folder with the real address:

   ```
   NEXT_PUBLIC_SITE_URL=https://www.yourdomain.co.uk
   ```

2. Start **MySQL** in the XAMPP Control Panel (the build reads the database).
3. Stop `npm run dev` if it is running, then:

   ```bash
   npm install
   npm run package:cpanel
   ```

This creates `deploy.zip`. It contains no passwords, customer photos or backups.

Pages are first built from your computer's database. The live content replaces them the first time the cron job runs (step 5).

## 3. Create the app (cPanel > Setup Node.js App)

| Field | Value |
|---|---|
| Node.js version | 24 (tested here). Otherwise 22 |
| Application mode | Production |
| Application root | `melare-app` (outside `public_html`) |
| Application URL | your domain, path empty |
| Application startup file | `app.js` |

Add these environment variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | `mysql://abc123_user:PASSWORD@localhost:3306/abc123_melare` |
| `NEXT_PUBLIC_SITE_URL` | the same address as in step 2 |
| `BETTER_AUTH_SECRET` | a new random value (below) |
| `CRON_SECRET` | another new random value |
| `PAYPAL_ENV` | `sandbox` while testing, `live` for real money |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` | from PayPal |
| `SMTP_HOST` | `mail.yourdomain.co.uk` |
| `SMTP_PORT` | `465` |
| `SMTP_USER` | the mailbox's full address (cPanel > **Email Accounts**) |
| `SMTP_PASSWORD` | that mailbox's password |
| `CONTACT_EMAIL` | who is told about bookings and orders, usually the same mailbox |
| `MYSQLDUMP_PATH` | only if backups report that `mysqldump` was not found, e.g. `/usr/bin/mysqldump` |

Random values:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 4. Upload and start

1. In **File Manager > Settings**, tick **Show Hidden Files** (the package has a `.next` folder).
2. Open `melare-app`, upload `deploy.zip` and **Extract** it there. Allow it to replace `app.js`.
3. **Do not click "Run NPM Install"**: everything is already included.
4. Back on the Node.js app page, **Save** and **Restart**.
5. Open the site, then wait a minute. The first start creates the database tables. The app's log shows `Database is up to date.`
6. Turn on **Force HTTPS Redirect** under cPanel > Domains, and check the padlock (**SSL/TLS Status** issues the certificate).

## 5. Add the cron job (required)

Reminders, clearing abandoned checkouts, deleting old photos and daily backups **only run if you add this**. In cPanel > **Cron Jobs**, every 10 minutes (`*/10 * * * *`):

```bash
curl -fsS -m 300 -X POST -H "Authorization: Bearer YOUR_CRON_SECRET" https://www.yourdomain.co.uk/api/cron/tasks > /dev/null
```

Use the exact address from step 2: a redirect (for example from the address without `www`) makes it do nothing.

## 6. Create the administrator

1. On the live site, **sign up** with your email.
2. In cPanel > **phpMyAdmin**, select the database, open the **SQL** tab and run:

   ```sql
   UPDATE `user` SET `role` = 'admin' WHERE `email` = 'you@example.com';
   ```

3. Sign out, sign in again and open `/admin`.

## 7. Connect PayPal and email

- PayPal webhook address: `https://www.yourdomain.co.uk/api/paypal/webhook` (events are listed in the README).
- In cPanel > **Email Deliverability**, check that SPF and DKIM are valid.
- Set the contact person's email in **Admin > Settings**.
- Test: sign up with an outside address (such as Gmail). The welcome email should arrive, and a copy should appear in the mailbox's **Sent** folder.

## 8. Check it

- [ ] Home, shop, services and sign-in pages load.
- [ ] Upload a photo in the dashboard. It appears on the site.
- [ ] Make a booking with a reference photo and view it in the dashboard.
- [ ] A sandbox payment succeeds.
- [ ] After 10 minutes, **Admin > Backups and exports** shows a backup.
- [ ] Sign-in and contact forms do not report "too many attempts" for ordinary use. Rate limiting depends on the server passing on visitors' addresses, which has not been checked on Krystal.

## Updating the site

1. Make a backup in the dashboard and download it.
2. Run `npm run package:cpanel` on your computer.
3. In File Manager, delete **only the `.next` folder** inside `melare-app`.
4. Upload `deploy.zip`, extract it there, and **Restart**.

**Never delete the `melare-app` folder or empty it:** `storage` (photos) and `backups` live inside it. Database updates apply when the app starts.

## Copying existing content to the new site (optional)

To start with the content on your computer, do this **before the first start**:

1. Run `npm run backup`, then import `backups/<newest>/database.sql` into the empty database with phpMyAdmin.
2. Build with `npm run package:cpanel -- --with-uploads`, which adds your public photos.

This copies everything in your local database, including test accounts and orders. Use `--with-uploads` only for the first upload.

Content entered on another host (such as Railway) needs converting first: do not import it directly.

## Disk space and backups

- Photos are resized and saved as WebP.
- Backups share unchanged photos, so extra backups mostly cost only the size of the database copy. A single backup still needs as much room as the photos.
- Customers' reference photos are deleted 90 days after the appointment (**Admin > Settings**). Older backups keep them until those backups are replaced.
- Backups sit on the same server. Download copies regularly.
- To restore on Krystal: import the backup's `database.sql` with phpMyAdmin, then copy its `uploads` and `private` folders into `melare-app/storage` with File Manager.

## If it does not start

Open `stderr.log` in `melare-app` (or the log linked on the Node.js app page) and read the last lines. Common causes are a wrong `DATABASE_URL`, a missing variable or an older Node.js version.
