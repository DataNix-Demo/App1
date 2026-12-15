class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

function text(value, field, { required = false, max = 200, fallback = '' } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ValidationError(`${field} is required`);
    return fallback;
  }
  if (typeof value !== 'string') throw new ValidationError(`${field} must be a string`);
  const trimmed = value.trim();
  if (required && trimmed === '') throw new ValidationError(`${field} is required`);
  if (trimmed.length > max) throw new ValidationError(`${field} must be at most ${max} characters`);
  return trimmed || fallback;
}

// Amounts arrive in whole currency units (e.g. 25.50) and are stored as cents.
function amountToCents(value, field, { max = 10_000_000 } = {}) {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ValidationError(`${field} must be a number`);
  const cents = Math.round(n * 100);
  if (cents <= 0) throw new ValidationError(`${field} must be greater than 0`);
  if (cents > max * 100) throw new ValidationError(`${field} must be at most ${max}`);
  return cents;
}

function id(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > 2_147_483_647) throw new ValidationError('invalid id');
  return n;
}

function campaignInput(body = {}) {
  return {
    title: text(body.title, 'title', { required: true, max: 120 }),
    description: text(body.description, 'description', { max: 5000 }),
    organizer: text(body.organizer, 'organizer', { required: true, max: 80 }),
    goalCents: amountToCents(body.goal, 'goal'),
  };
}

function donationInput(body = {}) {
  return {
    donorName: text(body.donorName, 'donorName', { max: 80, fallback: 'Anonymous' }),
    amountCents: amountToCents(body.amount, 'amount', { max: 100_000 }),
    message: text(body.message, 'message', { max: 500 }),
  };
}

module.exports = { ValidationError, campaignInput, donationInput, id, amountToCents };
