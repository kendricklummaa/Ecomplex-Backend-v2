// backend/services/emailService.js
const { Resend } = require('resend');
const logger = require('../middlewares/logger');

const resend = new Resend(process.env.RESEND_API_KEY);

// ─── DESIGN SYSTEM ────────────────────────────────────────────────────────────
// All email templates share this shell. Swap `accentHex` and `icon` per type.
// Padding is intentionally restrained: 16px inner, 24px card — email clients
// double-render padding, so less in source = correct on screen.

const BRAND = {
  name: 'Guuzell',
  year: 2026,
  supportEmail: 'support@guuzell.com',
  unsubscribeUrl: 'https://guuzell.com/unsubscribe',
  logoText: 'G', // text fallback for logo
};

const ACCENTS = {
  green:  '#16a34a',
  blue:   '#1d4ed8',
  red:    '#b91c1c',
  amber:  '#b45309',
  slate:  '#1e293b',
  teal:   '#0f766e',
  violet: '#6d28d9',
};

/**
 * Wraps content in the universal email shell.
 * @param {object} opts
 * @param {string} opts.accent   - Hex color for header bar + CTA button
 * @param {string} opts.icon     - Emoji icon in header (renders in most clients)
 * @param {string} opts.heading  - Card heading text
 * @param {string} opts.body     - Inner HTML (rows, paragraphs, notices)
 * @param {string} [opts.cta]    - CTA button HTML (use makeCta())
 * @param {string} [opts.footer] - Extra footer line (e.g. "© handled separately")
 */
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

/** Renders a two-column key/value table row */
const row = (label, value, valueColor = '#1e293b') =>
  `<tr>
    <td style="padding:8px 0;width:38%;color:#64748b;font-size:13px;vertical-align:top;border-bottom:1px solid #f1f5f9;">${label}</td>
    <td style="padding:8px 0;color:${valueColor};font-size:13px;font-weight:600;vertical-align:top;border-bottom:1px solid #f1f5f9;">${value}</td>
  </tr>`;

/** Wraps rows in a compact table */
const table = (rows) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:16px 0;">${rows}</table>`;

/** Pill-style call-to-action button */
const makeCta = (label, url, accent) =>
  `<a href="${url}" style="display:inline-block;padding:11px 28px;background:${accent};color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:6px;letter-spacing:0.2px;">${label}</a>`;

/** Highlighted notice box */
const notice = (text, bg = '#fefce8', border = '#fbbf24', textColor = '#92400e') =>
  `<div style="background:${bg};border-left:3px solid ${border};border-radius:0 6px 6px 0;padding:10px 14px;margin:16px 0;">
    <p style="margin:0;font-size:13px;color:${textColor};line-height:1.5;">${text}</p>
  </div>`;

/** Standard greeting paragraph */
const greet = (name) =>
  `<p style="margin:0 0 12px;font-size:14px;color:#334155;">Hi <strong>${name}</strong>,</p>`;

/** Body paragraph */
const para = (text) =>
  `<p style="margin:0 0 12px;font-size:14px;color:#475569;line-height:1.6;">${text}</p>`;

// ─── EMAIL BUILDER ─────────────────────────────────────────────────────────────

const sendEmail = async ({ to, type, data }) => {
  try {
    let subject, html, textFallback;

    // ── 1. ORDER EMAILS ────────────────────────────────────────────────────────

    if (type === 'orderReceived') {
      subject = `New order #${data.orderId} received`;
      textFallback = `New order received. Order ID: ${data.orderId}. Buyer: ${data.buyerName}. Total: ${data.total}.`;
      html = shell({
        accent: ACCENTS.slate,
        icon: '🛍️',
        heading: 'New Order Received',
        body: `
          ${greet(data.storeName)}
          ${para('A new order has been placed on your store and is awaiting processing.')}
          ${table(
            row('Order ID', data.orderId) +
            row('Buyer', data.buyerName) +
            row('Total', data.total, ACCENTS.slate)
          )}
          ${para('Please log in to your dashboard to review and prepare this order.')}
        `,
        cta: makeCta('View Order', 'https://guuzell.com/vendor-order', ACCENTS.slate),
      });
    }

    else if (type === 'orderConfirmation') {
      const isMulti = data.orderCount > 1;
      subject = isMulti
        ? `Your ${data.orderCount} orders have been placed`
        : `Your order #${data.orderId} is confirmed`;
      textFallback = `Order confirmed. Order ID: ${data.orderId}. Total: ${data.total}.`;
      html = shell({
        accent: ACCENTS.green,
        icon: '✅',
        heading: isMulti ? `${data.orderCount} Orders Confirmed` : 'Order Confirmed',
        body: `
          ${greet(data.buyerName)}
          ${para(isMulti
            ? `Your <strong>${data.orderCount} orders</strong> have been placed successfully.`
            : 'Your order has been placed successfully.'
          )}
          ${table(
            row('Order ID(s)', data.orderId) +
            row('Store(s)', data.storeName) +
            row('Total', data.total, ACCENTS.green) +
            (data.estDelivery ? row('Est. Delivery', data.estDelivery) : '') +
            (data.discount    ? row('Discount', data.discount, ACCENTS.red)    : '')
          )}
          ${notice('Your payment is held securely in Guuzell Escrow and will be released to the seller only after you confirm delivery.', '#f0fdf4', ACCENTS.green, '#166534')}
        `,
        cta: makeCta('Track Your Orders', 'https://guuzell.com/orders', ACCENTS.green),
      });
    }

    else if (type === 'adminNewOrder') {
      const isMulti = data.orderCount > 1;
      subject = isMulti
        ? `${data.orderCount} new orders — ${data.totalPlatformFee} platform fee`
        : `New order — ${data.totalPlatformFee || data.platformFee} platform fee`;
      textFallback = `New order received. Buyer: ${data.buyerName}. Platform fee: ${data.totalPlatformFee || data.platformFee}.`;
      html = shell({
        accent: ACCENTS.slate,
        icon: '📊',
        heading: isMulti ? `${data.orderCount} New Orders` : 'New Order',
        body: `
          ${para(`A purchase was completed by <strong>${data.buyerName}</strong>.`)}
          ${data.adminOrderRows
            ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:16px 0;font-size:13px;border-collapse:collapse;">
                <thead>
                  <tr style="border-bottom:2px solid #e2e8f0;">
                    <th style="padding:6px 8px;text-align:left;color:#64748b;font-weight:600;">Order ID</th>
                    <th style="padding:6px 8px;text-align:left;color:#64748b;font-weight:600;">Store</th>
                    <th style="padding:6px 8px;text-align:left;color:#64748b;font-weight:600;">Amount</th>
                    <th style="padding:6px 8px;text-align:left;color:#64748b;font-weight:600;">Fee</th>
                  </tr>
                </thead>
                <tbody>${data.adminOrderRows}</tbody>
              </table>
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:12px 0;background:#f0fdf4;border-radius:6px;padding:12px;font-size:14px;">
                <tr>
                  <td style="color:#166534;padding:4px 12px;"><strong>Grand Total</strong></td>
                  <td style="color:#166534;padding:4px 12px;text-align:right;"><strong>${data.grandTotal}</strong></td>
                </tr>
                <tr>
                  <td style="color:${ACCENTS.green};padding:4px 12px;"><strong>Platform Fee Earned</strong></td>
                  <td style="color:${ACCENTS.green};padding:4px 12px;text-align:right;"><strong>${data.totalPlatformFee}</strong></td>
                </tr>
              </table>`
            : table(
                row('Order ID', data.orderId || '—') +
                row('Store', data.storeName || '—') +
                row('Buyer', data.buyerName) +
                row('Total', data.total) +
                row('Platform Fee', data.platformFee, ACCENTS.green)
              )
          }
        `,
        cta: makeCta('View All Orders', 'https://guuzell.com/admin-order', ACCENTS.slate),
        footer: 'Revenue Notification',
      });
    }

    else if (type === 'delivered') {
      subject = `Action required: confirm delivery for order #${data.orderId}`;
      textFallback = `Your order #${data.orderId} has been marked as delivered. Verification code: ${data.verificationCode}.`;
      html = shell({
        accent: ACCENTS.blue,
        icon: '📦',
        heading: 'Order Marked as Delivered',
        body: `
          ${greet(data.buyerName)}
          ${para(`<strong>${data.storeName}</strong> has marked your order as delivered. Please verify receipt to release payment to the seller.`)}
          ${table(
            row('Order ID', data.orderId) +
            row('Verification Code', `<span style="font-size:20px;letter-spacing:3px;color:${ACCENTS.blue};">${data.verificationCode}</span>`)
          )}
          ${notice('Enter the verification code on your orders page to confirm delivery and release payment.', '#eff6ff', ACCENTS.blue, '#1e3a8a')}
        `,
        cta: makeCta('Verify Delivery', `https://guuzell.com/order/${data.orderId}`, ACCENTS.blue),
      });
    }

    else if (type === 'completed') {
      subject = `Order #${data.orderId} completed — funds released`;
      textFallback = `Order #${data.orderId} completed. Total: ${data.total}. Funds are now in your withdrawable balance.`;
      html = shell({
        accent: ACCENTS.green,
        icon: '🎉',
        heading: 'Order Completed',
        body: `
          ${greet(data.storeName)}
          ${para('The buyer has confirmed delivery. Your funds have been released.')}
          ${table(
            row('Order ID', data.orderId) +
            row('Amount Released', data.total, ACCENTS.green)
          )}
          ${para('Funds are now available in your withdrawable balance.')}
        `,
        cta: makeCta('View Wallet', 'https://guuzell.com/account-vendor', ACCENTS.green),
      });
    }

    else if (type === 'admincompleted') {
      subject = `Order #${data.orderId} completed`;
      textFallback = `Order #${data.orderId} completed. Total: ${data.total}.`;
      html = shell({
        accent: ACCENTS.green,
        icon: '✔️',
        heading: 'Order Completed',
        body: `
          ${greet('Admin')}
          ${para('A buyer has verified and confirmed delivery of their order.')}
          ${table(
            row('Order ID', data.orderId) +
            row('Total', data.total, ACCENTS.green)
          )}
          ${para('Funds have been released to the vendor\'s withdrawable balance.')}
        `,
        cta: makeCta('View Orders', 'https://guuzell.com/account-vendor', ACCENTS.green),
      });
    }

    // ── 2. WITHDRAWAL EMAILS ───────────────────────────────────────────────────

    else if (type === 'withdrawalPaid') {
      subject = `Your withdrawal of ${data.amount} has been processed`;
      textFallback = `Withdrawal of ${data.amount} to ${data.bankName} (${data.accountNumber}) processed successfully.`;
      html = shell({
        accent: ACCENTS.green,
        icon: '💳',
        heading: 'Withdrawal Processed',
        body: `
          ${para('Your withdrawal request has been approved and processed.')}
          ${table(
            row('Amount', data.amount, ACCENTS.green) +
            row('Bank', data.bankName) +
            row('Account', data.accountNumber)
          )}
          ${notice('Funds typically arrive within 1–2 business days depending on your bank.', '#f0fdf4', ACCENTS.green, '#166534')}
        `,
      });
    }

    else if (type === 'withdrawalRejected') {
      subject = `Your withdrawal request was not approved`;
      textFallback = `Withdrawal of ${data.amount} was not approved. Reason: ${data.note}. Funds have been returned to your wallet.`;
      html = shell({
        accent: ACCENTS.red,
        icon: '⚠️',
        heading: 'Withdrawal Not Approved',
        body: `
          ${para('Unfortunately, your withdrawal request could not be processed at this time.')}
          ${table(
            row('Amount', data.amount) +
            row('Reason', data.note, ACCENTS.red)
          )}
          ${notice('Your funds have been returned to your wallet and are available for withdrawal again.', '#fef2f2', ACCENTS.red, '#991b1b')}
        `,
      });
    }

    else if (type === 'withdrawalRequested') {
      subject = `New withdrawal request from ${data.requesterName}`;
      textFallback = `New withdrawal request received. Request ID: ${data.requestId}. User: ${data.requesterName}. Amount: ${data.amount}. Bank: ${data.bankName}. Account: ${data.bankAccountName} (${data.bankAccount}).`;
      html = shell({
        accent: ACCENTS.amber,
        icon: '💸',
        heading: 'Withdrawal Request Pending',
        body: `
          ${greet('Admin')}
          ${para('A user has requested a withdrawal and it is waiting for review.')}
          ${table(
            row('Request ID', data.requestId, ACCENTS.amber) +
            row('User', data.requesterName) +
            row('Email', data.requesterEmail) +
            (data.requesterPhone ? row('Phone', data.requesterPhone) : '') +
            row('Amount', data.amount, ACCENTS.amber) +
            row('Bank Name', data.bankName) +
            row('Account Name', data.bankAccountName) +
            row('Account Number', data.bankAccount) +
            (data.storeName ? row('Store', data.storeName) : '') +
            row('Status', 'Pending', ACCENTS.amber)
          )}
          ${notice('Please review this withdrawal request from the admin dashboard.', '#fffbeb', ACCENTS.amber, '#92400e')}
        `,
        cta: makeCta('Review Withdrawals', 'https://guuzell.com/admin/withdrawals', ACCENTS.amber),
        footer: 'Admin Notification',
      });
    }

    // ── 3. DISPUTE EMAILS ──────────────────────────────────────────────────────

    else if (type === 'dispute_created') {
      const isBuyer = data.role === 'buyer';
      const otherName  = isBuyer ? data.storeName : data.initiatorName;
      const otherLabel = isBuyer ? 'Store' : 'Buyer';
      const greetingName = isBuyer ? data.initiatorName : data.storeName;

      subject = `Dispute opened on order #${data.orderId}`;
      textFallback = `A dispute has been opened on order #${data.orderId}. Ticket: #${data.ticketId}.`;
      html = shell({
        accent: ACCENTS.red,
        icon: '🔔',
        heading: 'Dispute Opened',
        body: `
          ${greet(greetingName)}
          ${para(`Your dispute has been raised on <strong>Order #${data.orderId}</strong> with <strong>${otherLabel}: ${otherName}</strong>.`)}
          ${table(
            row('Ticket ID', `#${data.ticketId}`, ACCENTS.red) +
            row('Reason', data.subject)
          )}
          ${notice('Your request has been received. The vendor has been notified and the issue will be reviewed shortly.', '#fef2f2', ACCENTS.red, '#991b1b')}
          ${para('Our team will mediate fairly and keep you updated.')}
        `,
        cta: makeCta('View Dispute', `https://guuzell.com/disputes/${data.ticketId}`, ACCENTS.red),
      });
    }

    else if (type === 'vendor_dispute_created') {
      const isBuyer = data.role === 'buyer';
      const otherName  = isBuyer ? data.storeName : data.initiatorName;
      const otherLabel = isBuyer ? 'Store' : 'Buyer';
      const greetingName = isBuyer ? data.initiatorName : data.storeName;

      subject = `Dispute opened on order #${data.orderId} — response required`;
      textFallback = `A dispute has been opened on order #${data.orderId}. Ticket: #${data.ticketId}. Please respond within 1 hour.`;
      html = shell({
        accent: ACCENTS.red,
        icon: '⚖️',
        heading: 'Dispute Opened',
        body: `
          ${greet(greetingName)}
          ${para(`A dispute has been raised on <strong>Order #${data.orderId}</strong> with <strong>${otherLabel}: ${otherName}</strong>.`)}
          ${table(
            row('Ticket ID', `#${data.ticketId}`, ACCENTS.red) +
            row('Reason', data.subject)
          )}
          ${notice('<strong>Response required:</strong> Please log in and navigate to the disputes section within 1 hour to review the conversation.', '#fef2f2', ACCENTS.red, '#991b1b')}
          ${para('Our team will mediate fairly and keep you updated.')}
        `,
        cta: makeCta('View Dispute', `https://guuzell.com/disputes/${data.ticketId}`, ACCENTS.red),
      });
    }

    else if (type === 'dispute_message') {
      subject = `New message in dispute #${data.ticketId}`;
      textFallback = `New message from ${data.sender} in dispute #${data.ticketId}: ${data.text}`;
      html = shell({
        accent: ACCENTS.blue,
        icon: '💬',
        heading: 'New Message in Dispute',
        body: `
          ${table(
            row('Ticket', `#${data.ticketId}`) +
            row('From', data.sender)
          )}
          <div style="background:#f8fafc;border-left:3px solid ${ACCENTS.blue};border-radius:0 6px 6px 0;padding:10px 14px;margin:16px 0;">
            <p style="margin:0;font-size:14px;color:#334155;line-height:1.6;">${data.text}</p>
          </div>
          ${para('Please log in to reply and keep the conversation moving.')}
        `,
        cta: makeCta('Reply Now', 'https://guuzell.com/admin-support', ACCENTS.blue),
      });
    }

    else if (type === 'dispute_resolved') {
      subject = `Dispute #${data.ticketId} has been resolved`;
      textFallback = `Dispute #${data.ticketId} resolved. Order: ${data.orderId || 'N/A'}. Resolution: ${data.resolution}.`;
      html = shell({
        accent: ACCENTS.green,
        icon: '✅',
        heading: 'Dispute Resolved',
        body: `
          ${para('This dispute has been reviewed and a resolution has been reached.')}
          ${table(
            row('Ticket ID', data.ticketId) +
            row('Order ID', data.orderId || 'N/A') +
            row('Resolution', data.resolution) +
            (data.refundAmount ? row('Refund', data.refundAmount, ACCENTS.green) : '')
          )}
          ${para('This dispute is now closed. If you have further concerns, please open a new support ticket.')}
        `,
      });
    }

    // ── 4. SUPPORT TICKET EMAILS ───────────────────────────────────────────────

    else if (type === 'ticket_created') {
      subject = `New support ticket: ${data.ticketId}`;
      textFallback = `New support ticket created. Ticket ID: ${data.ticketId}. Subject: ${data.subject}.`;
      html = shell({
        accent: ACCENTS.red,
        icon: '🎫',
        heading: 'New Support Ticket',
        body: `
          ${para('A new ticket has been submitted and requires your attention.')}
          ${table(
            row('Ticket ID', data.ticketId, ACCENTS.red) +
            row('Type', data.type === 'dispute' ? 'Dispute' : 'Support') +
            row('Subject', data.subject)
          )}
        `,
        cta: makeCta('View All Tickets', 'https://guuzell.com/admin-support', ACCENTS.red),
      });
    }

    else if (type === 'support_confirmation') {
      subject = `We received your support request — ${data.ticketId}`;
      textFallback = `Your support ticket ${data.ticketId} has been received. Our team will respond shortly.`;
      html = shell({
        accent: ACCENTS.teal,
        icon: '📩',
        heading: "We've Got Your Request",
        body: `
          ${greet(data.name)}
          ${para('Your support ticket has been received and is in the queue. Our team will get back to you as soon as possible.')}
          ${table(
            row('Ticket ID', data.ticketId, ACCENTS.teal)
          )}
          ${notice('You will receive an email notification whenever there is a reply on your ticket.', '#f0fdfa', ACCENTS.teal, '#134e4a')}
        `,
        cta: makeCta('View Your Tickets', 'https://guuzell.com/support', ACCENTS.teal),
      });
    }

    else if (type === 'ticket_message') {
      subject = `New reply on ticket ${data.ticketId}`;
      textFallback = `${data.sender} replied on ticket ${data.ticketId}: ${data.text || '(media attached)'}`;
      html = shell({
        accent: ACCENTS.blue,
        icon: '💬',
        heading: 'New Reply on Your Ticket',
        body: `
          ${greet(data.name)}
          ${para(`<strong>${data.sender}</strong> replied on ticket <strong>${data.ticketId}</strong>.`)}
          ${data.text ? `
            <div style="background:#f8fafc;border-left:3px solid ${ACCENTS.blue};border-radius:0 6px 6px 0;padding:10px 14px;margin:16px 0;">
              <p style="margin:0;font-size:14px;color:#334155;line-height:1.6;word-break:break-word;">${data.text}</p>
            </div>` : ''}
          ${data.hasFiles ? `${para(`<em>${data.sender} also attached media files. View them in the ticket.</em>`)}` : ''}
          ${notice('Please do not reply to this email. Use the button below to respond in the ticket thread.', '#f8fafc', '#94a3b8', '#64748b')}
        `,
        cta: makeCta('Reply in Ticket', data.replyUrl, ACCENTS.blue),
      });
    }

    else if (type === 'support_resolved') {
      subject = `Your ticket ${data.ticketId} has been resolved`;
      textFallback = `Ticket ${data.ticketId} resolved. Admin note: ${data.adminNote}.`;
      html = shell({
        accent: ACCENTS.green,
        icon: '✅',
        heading: 'Ticket Resolved',
        body: `
          ${greet(data.name)}
          ${para('Your support request has been reviewed and marked as resolved.')}
          ${table(
            row('Ticket ID', data.ticketId, ACCENTS.green)
          )}
          <div style="background:#f0fdf4;border-left:3px solid ${ACCENTS.green};border-radius:0 6px 6px 0;padding:10px 14px;margin:16px 0;">
            <p style="margin:0 0 4px;font-size:12px;color:#16a34a;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;">Admin Note</p>
            <p style="margin:0;font-size:14px;color:#334155;line-height:1.6;">${data.adminNote}</p>
          </div>
          ${para('Thanks for your patience. If this issue returns, feel free to open a new ticket.')}
        `,
        cta: makeCta('View Tickets', 'https://guuzell.com/support', ACCENTS.green),
      });
    }

    // ── 5. INVOICE EMAIL ───────────────────────────────────────────────────────

    else if (type === 'invoiceReceived') {
      subject = `Invoice from ${data.storeName}: ${data.total}`;
      textFallback = `You have a new invoice from ${data.storeName} for ${data.total}. View and pay at: ${data.checkoutLink}`;
      html = shell({
        accent: ACCENTS.teal,
        icon: '🧾',
        heading: 'Invoice Received',
        body: `
          ${greet(data.buyerName)}
          ${para(`<strong>${data.storeName}</strong> has sent you an invoice for the following:`)}
          ${table(
            row('Item', data.itemName) +
            row('Quantity', data.quantity) +
            row('Item Cost', data.itemCost) +
            row('Delivery', data.deliveryCost) +
            row('Total', data.total, ACCENTS.teal) +
            (data.estDelivery !== 'TBD' ? row('Est. Delivery', data.estDelivery) : '')
          )}
          ${data.note !== 'None'
            ? notice(`<strong>Note from seller:</strong> ${data.note}`, '#fefce8', '#fbbf24', '#92400e')
            : ''}
          ${para(`This invoice expires on <strong>${data.expiresAt}</strong>.`)}
          ${notice('If you did not expect this invoice, please disregard this email.', '#f8fafc', '#94a3b8', '#64748b')}
        `,
        cta: makeCta('View & Pay Invoice', data.checkoutLink, ACCENTS.teal),
        footer: 'Secure payments protected by Guuzell Escrow',
      });
    }

    // ── 6. ERRAND / SERVICE EMAILS ─────────────────────────────────────────────

    else if (type === 'service_received') {
      subject = `New service request: ${data.orderId}`;
      textFallback = `New service request from ${data.requesterName}. Amount: ₦${data.amount.toLocaleString()}. Request ID: ${data.orderId}.`;
      html = shell({
        accent: ACCENTS.green,
        icon: '🏃',
        heading: 'New Service Request',
        body: `
          ${greet(data.runnerName || 'Runner')}
          ${para('A user has sent a service request and payment has been placed in escrow.')}
          ${table(
            row('Request ID', data.orderId) +
            row('From', data.requesterName) +
            row('Amount (to you)', `₦${data.amount.toLocaleString()}`, ACCENTS.green)
          )}
          ${para('Log in to your dashboard, accept the request, and update the status when you begin.')}
        `,
        cta: makeCta('View Requests', 'https://guuzell.com/services', ACCENTS.green),
      });
    }

    else if (type === 'service_created') {
      subject = `Service request sent: ${data.orderId}`;
      textFallback = `Your service request to ${data.runnerName} has been sent. Amount: ₦${data.amount.toLocaleString()}. Request ID: ${data.orderId}.`;
      html = shell({
        accent: ACCENTS.blue,
        icon: '📤',
        heading: 'Service Request Sent',
        body: `
          ${greet(data.requesterName || 'Customer')}
          ${para('Your service request has been sent and payment is held securely in escrow.')}
          ${table(
            row('Request ID', data.orderId) +
            row('To', data.runnerName) +
            row('Amount', `₦${data.amount.toLocaleString()}`, ACCENTS.blue)
          )}
          ${notice('Payment is held in Guuzell Escrow and will only be released to the runner once you confirm the service is complete.', '#eff6ff', ACCENTS.blue, '#1e3a8a')}
        `,
        cta: makeCta('View My Services', 'https://guuzell.com/services', ACCENTS.blue),
      });
    }

    else if (type === 'adminNewService') {
      subject = `New errand service — ₦${data.adminFee} platform fee`;
      textFallback = `New service created. Requester: ${data.requesterName}. Runner: ${data.runnerName}. Fee: ₦${data.adminFee.toLocaleString()}.`;
      html = shell({
        accent: ACCENTS.slate,
        icon: '📊',
        heading: 'New Errand Service',
        body: `
          ${para('A new errand service has been created on the platform.')}
          ${table(
            row('Request ID', data.orderId) +
            row('Requester', data.requesterName) +
            row('Runner', data.runnerName) +
            row('Total Amount', `₦${data.amount.toLocaleString()}`) +
            row('Platform Fee', `₦${data.adminFee.toLocaleString()}`, ACCENTS.green)
          )}
        `,
        cta: makeCta('View Service Requests', 'https://guuzell.com/admin/services', ACCENTS.slate),
        footer: 'Revenue Notification',
      });
    }

    else if (type === 'service_verification') {
      subject = `Verify your completed service: ${data.orderId}`;
      textFallback = `Your service has been marked as complete. Verification code: ${data.code}. Enter it at guuzell.com/services to release payment.`;
      html = shell({
        accent: ACCENTS.amber,
        icon: '🔑',
        heading: 'Service Complete — Verify Now',
        body: `
          ${para('The runner has marked your service as complete. Please verify to release payment.')}
          ${table(row('Request ID', data.orderId))}
          <div style="text-align:center;margin:20px 0;padding:16px;background:#fefce8;border-radius:8px;border:1px solid #fde68a;">
            <p style="margin:0 0 4px;font-size:12px;color:#92400e;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;">Verification Code</p>
            <p style="margin:0;font-size:32px;font-weight:800;letter-spacing:6px;color:${ACCENTS.amber};">${data.code}</p>
          </div>
          ${para('Enter this code on your services page to confirm completion and release payment to the runner.')}
        `,
        cta: makeCta('Verify & Release Payment', 'https://guuzell.com/services', ACCENTS.amber),
      });
    }

    else if (type === 'service_payment_released') {
      subject = `Payment released for service ${data.orderId}`;
      textFallback = `Payment of ₦${data.amount.toLocaleString()} has been released to your wallet for service ${data.orderId}.`;
      html = shell({
        accent: ACCENTS.green,
        icon: '💰',
        heading: 'Payment Released',
        body: `
          ${greet(data.runnerName || 'Runner')}
          ${para('The customer has confirmed your service. Payment has been released to your wallet.')}
          ${table(
            row('Request ID', data.orderId) +
            row('Amount Released', `₦${data.amount.toLocaleString()}`, ACCENTS.green)
          )}
          ${para('Funds are now available in your withdrawable balance.')}
        `,
        cta: makeCta('View Wallet', 'https://guuzell.com/wallet', ACCENTS.green),
      });
    }

    else if (type === 'chat_message') {
  const fromLabel = data.storeName
    ? `${data.senderName} <span style="color:#64748b;font-weight:400;">via</span> <strong>${data.storeName}</strong>`
    : `<strong>${data.senderName}</strong>`;

  subject = data.storeName
    ? `New message to ${data.storeName}`
    : `New message from ${data.senderName}`;

  textFallback = `${data.senderName}${data.storeName ? ` (${data.storeName})` : ''} sent you a message: ${data.text || '(media)'}. Reply at: ${data.chatUrl}`;

  html = shell({
    accent: ACCENTS.teal,
    icon: '💬',
    heading: 'New Message',
    body: `
      ${greet(data.recipientName)}
      ${para(`${fromLabel} sent you a message on Guuzell.`)}
      ${data.text ? `
        <div style="background:#f8fafc;border-left:3px solid ${ACCENTS.teal};border-radius:0 6px 6px 0;padding:10px 14px;margin:16px 0;">
          <p style="margin:0;font-size:14px;color:#334155;line-height:1.6;word-break:break-word;">${data.text}</p>
        </div>` : ''}
      ${data.hasMedia ? para('<em>Media attachment included — view it in the chat.</em>') : ''}
      ${notice('Reply directly in the app — do not respond to this email.', '#f0fdfa', ACCENTS.teal, '#134e4a')}
    `,
    cta: makeCta('Open Chat', data.chatUrl, ACCENTS.teal),
  });
}

//     else if (type === 'chat_message') {
//   subject = `New message from ${data.senderName}`;
//   textFallback = `${data.senderName} sent you a message: ${data.text || '(media)'}. Reply at: ${data.chatUrl}`;
//   html = shell({
//     accent: ACCENTS.teal,
//     icon: '💬',
//     heading: 'New Message',
//     body: `
//       ${greet(data.recipientName)}
//       ${para(`<strong>${data.senderName}</strong> sent you a message on Guuzell.`)}
//       ${data.text ? `
//         <div style="background:#f8fafc;border-left:3px solid ${ACCENTS.teal};border-radius:0 6px 6px 0;padding:10px 14px;margin:16px 0;">
//           <p style="margin:0;font-size:14px;color:#334155;line-height:1.6;word-break:break-word;">${data.text}</p>
//         </div>` : ''}
//       ${data.hasMedia ? para('<em>Media attachment included — view it in the chat.</em>') : ''}
//       ${notice('Reply directly in the app — do not respond to this email.', '#f0fdfa', ACCENTS.teal, '#134e4a')}
//     `,
//     cta: makeCta('Open Chat', data.chatUrl, ACCENTS.teal),
//   });
// }

// urgent trade post
else if (type === 'urgent_request_pending') {
  subject = `New urgent request pending approval`;
  textFallback = `A new urgent request was submitted by ${data.posterName} and is waiting for your approval. Review at: ${data.adminUrl}`;
  html = shell({
    accent: ACCENTS.amber,
    icon: '⏳',
    heading: 'New Request Awaiting Approval',
    body: `
      ${greet('Admin')}
      ${para(`<strong>${data.posterName}</strong> submitted an urgent trade request that needs your review.`)}
      <div style="background:#fefce8;border-left:3px solid ${ACCENTS.amber};border-radius:0 6px 6px 0;padding:10px 14px;margin:16px 0;">
        <p style="margin:0;font-size:14px;color:#78350f;line-height:1.6;word-break:break-word;">${data.text}</p>
      </div>
      ${data.hasMedia ? para('<em>This request includes media attachments.</em>') : ''}
      ${notice('Approve or reject this request from the Urgent Request Manager.', '#fefce8', ACCENTS.amber, '#92400e')}
    `,
    cta: makeCta('Review Request', data.adminUrl, ACCENTS.amber),
  });
}

    else {
      throw new Error(`Invalid email type: ${type}`);
    }

    const response = await resend.emails.send({
      from: `Guuzell <${process.env.RESEND_FROM_EMAIL}>`,
      replyTo: 'support@guuzell.com',
      to,
      subject,
      html,
      text: textFallback || subject,
    });

    logger.info(`Email sent: ${type} → ${to}`);
    return response;
  } catch (error) {
    logger.error(`Failed to send ${type} email to ${to}: ${error.message}`);
    throw error;
  }
};

module.exports = { sendEmail };
