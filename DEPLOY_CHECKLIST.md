# VivoQuest Production Deployment Checklist

Before deploying VivoQuest for real patients, complete every item below:

1. **Set `ENV=production`**
   - Setting `ENV=production` disables automatic creation of the development test accounts (`admin@vivoquest.com` / `Admin123!`, `doctor@vivoquest.com` / `Doctor123!`, `nurse@vivoquest.com` / `Nurse123!`, `patient@vivoquest.com` / `Patient123!`).
   - Create real admin and doctor accounts with strong, unique passwords and delete or deactivate any leftover test accounts.

2. **Strong Secrets & Database Passwords**
   - Generate a long, random `JWT_SECRET` (at least 32 random bytes) — never use `change-me-in-production`.
   - Change PostgreSQL credentials (`vivoquest_dev`) to strong passwords and restrict database port access to the internal network only.

3. **CARE Admin Password**
   - Change the CARE integration user password (`CARE_PASSWORD`, currently `TestPassword123!` in development) and CARE Django superuser password.

4. **HTTPS Everywhere**
   - Serve the website (`web`), API (`backend`), and CARE behind TLS/HTTPS (e.g., Nginx/Caddy/ALB with valid certificates). Redirect all HTTP traffic to HTTPS.

5. **Restrict CORS to Production Domains**
   - Replace `allow_origins=["*"]` in `backend/app/main.py` with the exact production website origin(s) (e.g., `https://app.vivoquest.com`).

6. **Disable Debug Mode**
   - Ensure `DEBUG=False` in CARE and run FastAPI/Uvicorn without `--reload` or debug flags.

7. **Automated Backups**
   - Enable encrypted daily automated backups for PostgreSQL (`vivoquest` and CARE databases) and CARE file/object storage, and test restore procedures regularly.

8. **Login Rate Limiting & Audit Monitoring**
   - Verify `LOGIN_RATE_LIMIT_ATTEMPTS=5` and `LOGIN_RATE_LIMIT_WINDOW_MINUTES=15` remain enabled.
   - Monitor `audit_log` regularly for failed logins, rate-limit events, and report/patient access.
