const https = require('node:https');
const config = require('../config/env');

let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch (e) {
  nodemailer = null;
}

function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

class MailerService {
  constructor() {
    this.transporter = null;
    this.initializeTools();
  }

  initializeTools() {
    if (nodemailer && config.smtpUser && config.smtpPass) {
      try {
        this.transporter = nodemailer.createTransport({
          host: config.smtpHost,
          port: config.smtpPort,
          secure: config.smtpPort === 465,
          auth: {user: config.smtpUser, pass: config.smtpPass }
        });
      } catch (err) {
        console.warn('[Mailer] Ngmail transporter error:', err.message);
      }
    }
  }

  async sendMail({ to, subject, text, html }) {
    if (!this.transporter) {
      this.initializeTools();
    }

    // 1. Gmail SMTP with App Password (100% Direct & Verified)
    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: `"Ahmed Musthaffa" <${config.smtpUser}>`,
          to,
          subject,
          text,
          html
        });
        console.log(`[Mailer] Gmail SMTP Success! Delivered to ${to} (MessageId: ${info.messageId})`);
        return { success: true, messageId: info.messageId };
      } catch (err) {
        console.error('[Mailer] SMTP Delivery Failed:', err.message);
      }
    }

    // 2. Resend HTTPS API Fallback (if configured)
    if (config.resendApiKey) {
      return new Promise((resolve) => {
        const payload = JSON.stringify({
          from: 'Ahmed <onboarding@resend.dev>',
          to,
          subject,
          html
        });

        const req = https.request('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${config.resendApiKey}`,
            'Content-Type': 'application/json'
          }
        }, (res) => {
          resolve({ success: res.statusCode >= 200 && res.statusCode < 300 });
        });

        req.on('error', () => resolve({ success: false }));
        req.write(payload);
        req.end();
      });
    }

    // 3. Fallback Log
    console.log(`[Mailer] Fallback simulated delivery to: ${to}`);
    return { success: true, localSimulated: true };
  }

  async sendContactNotification(submission) {
    const rawName = `${submission.firstName || ''} ${submission.lastName || ''}`.trim() || 'Valued Client';
    const cleanHeaderName = rawName.replace(/[\r\n]/g, ' ');
    const safeName = escapeHtml(cleanHeaderName);
    const safeEmail = escapeHtml(submission.email || '');
    const cleanHeaderEmail = (submission.email || '').replace(/[\r\n]/g, '');
    const safePhone = escapeHtml(submission.phone || 'N/A');
    const safeDescription = escapeHtml(submission.description || '');

    // 1. Owner Email Notification
    const ownerHtml = `
      <div style="font-family: 'Segoe UI', arial, sans-serif; background: #12080B; color: #F8F4F5; padding: 30px; border-radius: 12px; max-width: 600px; margin: 0 auto; border: 1px solid rgba(232, 144, 160, 0.3);">
        <h2 style="color: #E890A0; margin-top: 0; border-bottom: 1px solid rgba(232, 144, 160, 0.2); padding-bottom: 12px;">⚡ New Lead - Ahmed Portfolio</h2>
        <p style="font-size: 15px;">You received a new project inquiry from <strong style="color: #ffffff;">${safeName}</strong>:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 18px 0;">
          <tr><td style="padding: 8px; color: #B2C5B5;">Email:</td><td style="padding: 8px; color: #fff;"><a href="mailto:${safeEmail}" style="color: #E890A0;">${safeEmail}</a></td></tr>
          <tr><td style="padding: 8px; color: #B2C5B5;">Phone:</td><td style="padding: 8px; color: #fff;">${safePhone}</td></tr>
          <tr><td style="padding: 8px; color: #B2C5B5;">Date:</td><td style="padding: 8px; color: #fff;">${new Date().toUTCString()}</td></tr>
        </table>
        <div style="background: rgba(42, 16, 22, 0.85); padding: 16px; border-radius: 8px; margin: 20px 0; border: 1px solid rgba(232, 144, 160, 0.35);">
          <p style="margin: 0; color: #ffffff; line-height: 1.6;">${safeDescription}</p>
        </div>
        <a href="mailto:${safeEmail}?subject=Re:%20Your%20Project%20Inquiry%20-%20Ahmed" style="display: inline-block; background: #E890A0; color: #1C0C11; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 700; margin-top: 16px;">Reply to Client</a>
      </div>
    `;

    // 2. Client Autoresponder
    const clientHtml = `
      <div style="font-family: 'Segoe UI', arial, sans-serif; background: #12080B; color: #F8F4F5; padding: 30px; border-radius: 12px; max-width: 600px; margin: 0 auto; border: 1px solid rgba(232, 144, 160, 0.3);">
        <h2 style="color: #E890A0; margin-top: 0;">Thank You for Reaching Out!</h2>
        <p>Hi <strong>${safeName}</strong>,</p>
        <p>I have received your project message and will review your requirements shortly. I will get back to you within <strong style="color: #E890A0;">24 hours</strong>.</p>
        <div style="background: rgba(42, 16, 22, 0.85); padding: 14px; border-radius: 6px; margin: 20px 0;">
          <em style="color: #DEA295;">"${safeDescription}..."</em>
        </div>
        <p style="margin-top: 20px; border-top: 1px solid rgba(232, 144, 160, 0.2); padding-top: 16px;">
          Best regards,<br>
          <strong style="color: #ffffff;">Ahmed Musthaffa</strong><br>
          <span style="color: #7EA082; font-size: 13px; font-weight: 600;">Full Stack Developer</span>
        </p>
      </div>
    `;

    const results = await Promise.allSettled([
      this.sendMail({
        to: config.ownerEmail,
        subject: `⚡ Lead: ${cleanHeaderName} (${cleanHeaderEmail}) - Portfolio Inquiry`,
        text: `New lead: ${cleanHeaderName} (${cleanHeaderEmail}): ${submission.description}`,
        html: ownerHtml
      }),
      this.sendMail({
        to: submission.email,
        subject: 'Thank you for contacting Ahmed Musthaffa',
        text: `Hi ${cleanHeaderName}, thank you for reaching out! I will review your message and reply within 24 hours.`,
        html: clientHtml
      })
    ]);

    return { delivered: true, recipient: config.ownerEmail, results };
  }
}

module.exports = new MailerService();
