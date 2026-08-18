// backend/services/authEmailService.js
const { Resend } = require('resend');

const resend = new Resend(process.env.RESEND_API_KEY);

// ─── SHARED DESIGN SYSTEM (mirrors emailService.js) ───────────────────────────

const BRAND = {
  name: 'Guuzell',
  year: 2026,
  unsubscribeUrl: 'https://guuzell.com/unsubscribe',
};

const ACCENTS = {
  teal:  '#0f766e',
  slate: '#1e293b',
};

const shell = ({ accent, icon, heading, body, cta = '', footer = '' }) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>${heading}</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%;mso-line-height-rule:exactly;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f1f5f9;padding:24px 0;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="560" style="max-width:560px;width:100%;">

          <!-- Header bar -->
          <tr>
            <td style="background:${accent};border-radius:8px 8px 0 0;padding:20px 24px;text-align:center;">
              <span style="font-size:28px;line-height:1;">${icon}</span>
              <h1 style="margin:8px 0 0;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:-0.3px;">
                ${heading}
              </h1>
            </td>
          </tr>

          <!-- Card body -->
          <tr>
            <td style="background:#ffffff;padding:24px;border-radius:0 0 8px 8px;border:1px solid #e2e8f0;border-top:none;">
              ${body}
              ${cta ? `<div style="text-align:center;margin-top:20px;">${cta}</div>` : ''}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:16px 0;text-align:center;">
              <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.6;">
                © ${BRAND.year} ${BRAND.name} &nbsp;·&nbsp;
                <a href="https://guuzell.com" style="color:#94a3b8;text-decoration:none;">guuzell.com</a>
                &nbsp;·&nbsp;
                <a href="${BRAND.unsubscribeUrl}" style="color:#94a3b8;text-decoration:none;">Unsubscribe</a>
              </p>
              ${footer ? `<p style="margin:4px 0 0;font-size:11px;color:#cbd5e1;">${footer}</p>` : ''}
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`.trim();

const makeCta = (label, url, accent) =>
  `<a href="${url}" style="display:inline-block;padding:11px 28px;background:${accent};color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:6px;letter-spacing:0.2px;">${label}</a>`;

const para = (text) =>
  `<p style="margin:0 0 12px;font-size:14px;color:#475569;line-height:1.6;">${text}</p>`;

const notice = (text, bg = '#fefce8', border = '#fbbf24', textColor = '#92400e') =>
  `<div style="background:${bg};border-left:3px solid ${border};border-radius:0 6px 6px 0;padding:10px 14px;margin:16px 0;">
    <p style="margin:0;font-size:13px;color:${textColor};line-height:1.5;">${text}</p>
  </div>`;

// ─── EMAIL FUNCTIONS ───────────────────────────────────────────────────────────

const sendSignupVerificationEmail = async (email, verificationLink) => {
  try {
    await resend.emails.send({
      from: `Guuzell <${process.env.RESEND_FROM_EMAIL}>`,
      replyTo: 'support@guuzell.com',
      to: [email],
      subject: 'Confirm your email address — Guuzell',
      text: `Welcome to Guuzell. Please verify your email by visiting: ${verificationLink}`,
      html: shell({
        accent: ACCENTS.teal,
        icon: '✉️',
        heading: 'Confirm Your Email',
        body: `
          ${para('Welcome to <strong>Guuzell Ecomplex</strong> — the trusted Escrow-as-a-Service platform where buyers are protected until delivery and vendors are guaranteed payment.')}
          ${para('To get started, please verify your email address by clicking the button below.')}
          ${notice(
            'This link is valid for 24 hours. If you did not create an account, you can safely ignore this email.',
            '#f0fdfa', ACCENTS.teal, '#134e4a'
          )}
        `,
        cta: makeCta('Verify Email Address', verificationLink, ACCENTS.teal),
        footer: 'Secure payments · Buyer protection · Vendor guarantees',
      }),
    });
  } catch (error) {
    throw new Error('Failed to send verification email');
  }
};

const sendPasswordResetCodeEmail = async (email, firstName, lastName, oobCode) => {
  const hasName = firstName && firstName !== 'User';
  const displayName = hasName ? `${firstName} ${lastName || ''}`.trim() : 'there';

  await resend.emails.send({
    from: `Guuzell <${process.env.RESEND_FROM_EMAIL}>`,
    replyTo: 'support@guuzell.com',
    to: [email],
    subject: 'Your password reset code — Guuzell',
    text: `Hi ${displayName}, your Guuzell password reset code is: ${oobCode}. It expires in 1 hour. If you did not request this, please ignore this email.`,
    html: shell({
      accent: ACCENTS.slate,
      icon: '🔐',
      heading: 'Password Reset',
      body: `
        ${para(`Hi <strong>${displayName}</strong>,`)}
        ${para('We received a request to reset the password on your Guuzell account. Enter the code below in the app to set a new password.')}
        <div style="text-align:center;margin:20px 0;padding:16px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">
          <p style="margin:0 0 6px;font-size:11px;color:#64748b;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;">Reset Code</p>
          <p style="margin:0;font-size:34px;font-weight:800;letter-spacing:8px;color:${ACCENTS.slate};font-family:'Courier New',Courier,monospace;">${oobCode}</p>
          <p style="margin:6px 0 0;font-size:12px;color:#94a3b8;">Expires in 1 hour</p>
        </div>
        ${notice(
          `Didn't request this? Your account is safe — just ignore this email. If you have concerns, contact us at <a href="mailto:support@guuzell.com" style="color:#0f766e;text-decoration:none;">support@guuzell.com</a>.`,
          '#f8fafc', '#94a3b8', '#475569'
        )}
      `,
    }),
  });
};

module.exports = { sendSignupVerificationEmail, sendPasswordResetCodeEmail };
