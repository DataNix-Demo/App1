class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const CATEGORIES = ['Community', 'Education', 'Health', 'Environment', 'Creative', 'Emergency', 'Other'];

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

function category(value) {
  const c = text(value, 'category', { max: 40, fallback: 'Other' });
  if (!CATEGORIES.includes(c)) throw new ValidationError(`category must be one of: ${CATEGORIES.join(', ')}`);
  return c;
}

function email(value) {
  const e = text(value, 'email', { required: true, max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new ValidationError('email is not valid');
  return e;
}

function password(value) {
  if (typeof value !== 'string' || value === '') throw new ValidationError('password is required');
  if (value.length < 8) throw new ValidationError('password must be at least 8 characters');
  if (value.length > 128) throw new ValidationError('password must be at most 128 characters');
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    throw new ValidationError('password must contain a letter and a number');
  }
  return value;
}

function signupInput(body = {}) {
  return {
    name: text(body.name, 'name', { required: true, max: 80 }),
    email: email(body.email),
    password: password(body.password),
  };
}

function loginInput(body = {}) {
  if (typeof body.password !== 'string' || body.password === '' || body.password.length > 128) {
    throw new ValidationError('email and password are required');
  }
  return { email: email(body.email), password: body.password };
}

function campaignInput(body = {}) {
  return {
    title: text(body.title, 'title', { required: true, max: 120 }),
    description: text(body.description, 'description', { max: 5000 }),
    category: category(body.category),
    goalCents: amountToCents(body.goal, 'goal'),
  };
}

function donationInput(body = {}) {
  return {
    anonymous: body.anonymous === true,
    amountCents: amountToCents(body.amount, 'amount', { max: 100_000 }),
    message: text(body.message, 'message', { max: 500 }),
  };
}

module.exports = {
  ValidationError, CATEGORIES,
  campaignInput, donationInput, signupInput, loginInput,
  id, amountToCents, email, password, category,
};
