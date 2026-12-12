const MAX_BODY_SIZE = 10 * 1024; // 10 KB

const LIMITS = {
  ism: 100,
  telefon: 30,
  xizmat: 100,
  izoh: 1000,
};

const SERVICE_LABELS = {
  ulgurji: 'Улгуржи етказиб бериш',
  xonadon: 'Хонадон ва интерьер учун танлаш',
  individual: 'Индивидуал ўлчам ва маслаҳат',
};

function sendJson(res, statusCode, data) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(statusCode).json(data);
  }
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_SIZE) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', reject);
  });
}

async function parseBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_SIZE) {
      throw new Error('BODY_TOO_LARGE');
    }
    return JSON.parse(req.body);
  }
  const raw = await readRawBody(req);
  if (!raw) return {};
  return JSON.parse(raw);
}

function cleanText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, {
      ok: false,
      error: 'Фақат POST сўрови қабул қилинади.',
    });
  }

  let body;
  try {
    body = await parseBody(req);
  } catch (err) {
    if (err && err.message === 'BODY_TOO_LARGE') {
      return sendJson(res, 413, {
        ok: false,
        error: 'Сўров ҳажми жуда катта.',
      });
    }
    return sendJson(res, 400, {
      ok: false,
      error: 'Нотўғри JSON формат.',
    });
  }

  if (!body || typeof body !== 'object') {
    return sendJson(res, 400, {
      ok: false,
      error: 'Маълумотлар нотўғри юборилган.',
    });
  }

  // Ko'rinmas tuzoq (honeypot) tekshiruvi: bot to'ldirgan bo'lsa jim qaytamiz
  if (typeof body.website === 'string' && body.website.trim().length > 0) {
    return sendJson(res, 200, { ok: true });
  }

  const ismRaw = typeof body.ism === 'string' ? body.ism.trim() : '';
  const telefonRaw = typeof body.telefon === 'string' ? body.telefon.trim() : '';
  const xizmatRaw = typeof body.xizmat === 'string' ? body.xizmat.trim() : '';
  const izohRaw = typeof body.izoh === 'string' ? body.izoh.trim() : '';

  if (ismRaw.length < 2 || ismRaw.length > LIMITS.ism) {
    return sendJson(res, 400, {
      ok: false,
      error: `Исм 2 тадан ${LIMITS.ism} тагача белги бўлиши керак.`,
    });
  }

  const phoneDigits = telefonRaw.replace(/\D/g, '');
  const phoneAllowedChars = /^[+\d\s\-()]+$/.test(telefonRaw);
  if (
    !phoneAllowedChars ||
    telefonRaw.length > LIMITS.telefon ||
    phoneDigits.length < 7 ||
    phoneDigits.length > 15
  ) {
    return sendJson(res, 400, {
      ok: false,
      error: 'Илтимос, тўғри телефон рақамини киритинг.',
    });
  }

  if (!xizmatRaw || xizmatRaw.length > LIMITS.xizmat) {
    return sendJson(res, 400, {
      ok: false,
      error: 'Илтимос, хизмат турини танланг.',
    });
  }

  if (izohRaw.length > LIMITS.izoh) {
    return sendJson(res, 400, {
      ok: false,
      error: `Изоҳ ${LIMITS.izoh} та белгидан ошмаслиги керак.`,
    });
  }

  const ism = cleanText(ismRaw, LIMITS.ism);
  const telefon = cleanText(telefonRaw, LIMITS.telefon);
  const xizmat = Object.prototype.hasOwnProperty.call(SERVICE_LABELS, xizmatRaw)
    ? SERVICE_LABELS[xizmatRaw]
    : cleanText(xizmatRaw, LIMITS.xizmat);
  const izoh = cleanText(izohRaw, LIMITS.izoh) || 'Кўрсатилмаган';

  const botToken = process.env.BOT_TOKEN;
  const chatId = process.env.CHAT_ID;

  if (!botToken || !chatId) {
    return sendJson(res, 500, {
      ok: false,
      error: 'Сервер созланмаган: BOT_TOKEN ёки CHAT_ID топилмади.',
    });
  }

  const text = [
    'Yangi ariza',
    '',
    `Ism: ${ism}`,
    `Telefon: ${telefon}`,
    `Xizmat: ${xizmat}`,
    `Izoh: ${izoh}`,
  ].join('\n');

  try {
    const tgRes = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
        }),
      }
    );

    const tgData = await tgRes.json().catch(() => null);

    if (!tgRes.ok || !tgData || !tgData.ok) {
      return sendJson(res, 502, {
        ok: false,
        error: 'Аризани Telegram орқали юбориб бўлмади.',
      });
    }

    return sendJson(res, 200, { ok: true });
  } catch {
    return sendJson(res, 502, {
      ok: false,
      error: 'Telegram сервери билан алоқада хатолик юз берди.',
    });
  }
}
