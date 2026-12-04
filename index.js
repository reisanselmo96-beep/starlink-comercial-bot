
const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
const pino = require("pino");

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");

// ==========================================
// 1. CONFIGURAÇÕES
// ==========================================

function limparNumero(n) {
  return String(n || "")
    .replace(/@s\.whatsapp\.net|@lid/g, "")
    .replace(/\D/g, "");
}

const NUMERO_BOT = limparNumero(
  process.env.NUMERO_BOT || "258871199047"
);

const ADMIN_NUMEROS = (process.env.ADMIN_NUMEROS || NUMERO_BOT)
  .split(",")
  .map(limparNumero)
  .filter(Boolean);

const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";
const PORT = Number(process.env.PORT || 3000);
const SETUP_KEY = process.env.SETUP_KEY || "";

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

const VIP_MB = 5120;

// DADOS DE PAGAMENTO
const MPESA_NUMERO = "841281459";
const MPESA_TITULAR = "LINDA";

const EMOLA_NUMERO = "871199047";
const EMOLA_TITULAR = "FRANCISCO";

let sock = null;
let estado = "a iniciar";
let codigo = "";
let codigoEm = 0;
let agendado = false;

const comprasEmProcessamento = new Set();

// ==========================================
// 2. TABELA DE PREÇOS
// ==========================================

const TABELA = `𝐒𝐭𝐚𝐫𝐥𝐢𝐧𝐤 𝐂𝐨𝐦𝐦𝐞𝐫𝐜𝐢𝐚𝐥
╭━━━ Internet ━━━╮
┃
┃ ━━━ DIÁRIO • 24H ━━━
┃ 💰 10MT → 370MB
┃ 💰 15MT → 570MB
┃ 💰 20MT → 750MB
┃ 💰 25MT → 1GB
┃ 💰 30MT → 1150MB
┃ 💰 35MT → 1300MB
┃ 💰 40MT → 1600MB
┃ 💰 45MT → 1800MB
┃ 💰 50MT → 2GB
┃ 💰 55MT → 2150MB
┃ 💰 60MT → 2350MB
┃ 💰 65MT → 2580MB
┃ 💰 70MT → 2780MB
┃
┃ ⚡ ATIVA NA HORA
┃ 📞 871199047
╰━━━━━━━━━━━━━━━╯`;

// ==========================================
// 3. PAGAMENTO
// ==========================================

const PAGAMENTO = `╭┉━─━┈─━┈━─━─━━┉⟐
┃ ✨ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐌𝐄𝐑𝐂𝐈𝐀𝐋
┃ 💳 ᴅᴀᴅᴏs ᴘᴀʀᴀ ᴘᴀɢᴀᴍᴇɴᴛᴏ
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 🔴 ᴍ-ᴘᴇsᴀ: ${MPESA_NUMERO}
┃ 👤 ᴛɪᴛᴜʟᴀʀ: ${MPESA_TITULAR}
┃
┃ 🟡 ᴇ-ᴍᴏʟᴀ: ${EMOLA_NUMERO}
┃ 👤 ᴛɪᴛᴜʟᴀʀ: ${EMOLA_TITULAR}
┃
┃ ✅ ᴇɴᴠɪᴀ ᴏ ᴄᴏᴍᴘʀᴏᴠᴀᴛɪᴠᴏ
┃ ᴀᴘᴏ́s ᴏ ᴘᴀɢᴀᴍᴇɴᴛᴏ.
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ ❤️ ᴏʙʀɪɢᴀᴅᴏ ᴘᴇʟᴀ ᴄᴏɴғɪᴀɴᴄ̧ᴀ!
┃ ✍️ ᴀssɪɴᴀᴅᴏ ᴘᴏʀ:
┃ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐌𝐄𝐑𝐂𝐈𝐀𝐋
╰┉━─━┈─━┈━─━─━━┉⟐`;

// ==========================================
// 4. SERVIDOR E CÓDIGO DE ASSOCIAÇÃO
// ==========================================

http.createServer((req, res) => {
  const u = new URL(req.url, "http://localhost");

  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8"
  });

  if (
    u.pathname === "/codigo" &&
    SETUP_KEY &&
    u.searchParams.get("k") === SETUP_KEY
  ) {
    const ativo = codigo && Date.now() - codigoEm < 180000;

    return res.end(`
      <meta http-equiv="refresh" content="4">
      <meta name="viewport" content="width=device-width">
      <body style="font:22px system-ui;text-align:center;padding:24px">
        <h2>STARLINK COMERCIAL</h2>
        <p>Número: <b>${NUMERO_BOT}</b></p>
        <p>Estado: <b>${estado}</b></p>
        <p>
          ${ativo
            ? "Código:<br><b style='font-size:46px'>" + codigo + "</b>"
            : "A aguardar código de associação."}
        </p>
      </body>
    `);
  }

  res.end("STARLINK COMERCIAL - BOT ONLINE");
}).listen(PORT, "0.0.0.0", () => {
  console.log("Servidor ativo na porta " + PORT);
});

// ==========================================
// 5. FUNÇÕES GERAIS
// ==========================================

const jidNumero = jid =>
  jid ? limparNumero(String(jid).split("@")[0].split(":")[0]) : "";

const isGrupo = jid =>
  Boolean(jid && jid.endsWith("@g.us"));

const isAdmin = numero =>
  ADMIN_NUMEROS.includes(limparNumero(numero));

const formatarMT = valor =>
  `${Number(valor || 0).toFixed(2)}MT`;

function formatarGB(mb) {
  return `${Number((Number(mb || 0) / 1024).toFixed(1))}GB`;
}

function dataMaputo() {
  return new Date().toLocaleString("pt-PT", {
    timeZone: "Africa/Maputo"
  });
}

function extrairTexto(msg) {
  let m = msg.message || {};

  m =
    m.ephemeralMessage?.message ||
    m.viewOnceMessage?.message ||
    m.viewOnceMessageV2?.message ||
    m;

  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ""
  ).trim();
}

function contextoDe(msg) {
  const m = msg.message || {};

  return (
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.documentMessage?.contextInfo ||
    null
  );
}

function textoCitado(q) {
  if (!q) return "";

  return (
    q.conversation ||
    q.extendedTextMessage?.text ||
    q.imageMessage?.caption ||
    q.videoMessage?.caption ||
    q.documentMessage?.caption ||
    ""
  ).trim();
}

function converterQuantidade(v) {
  const m = String(v || "")
    .toLowerCase()
    .replace(",", ".")
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*(gb|g|mb|m)$/);

  if (!m) return 0;

  const q = Number(m[1]);

  if (!Number.isFinite(q) || q <= 0) return 0;

  return Math.round(
    m[2] === "gb" || m[2] === "g"
      ? q * 1024
      : q
  );
}

// ==========================================
// 6. RECONHECIMENTO DE COMPROVATIVOS
// ==========================================

function referenciaComprovativo(texto, numero, idMsg = "") {
  const t = String(texto || "");

  const r =
    t.match(/\b((?:DL|PP)[0-9A-Z.]{5,})\b/i) ||
    t.match(/\b(AUTO-[0-9A-F]{10,})\b/i) ||
    t.match(/(?:refer[eê]ncia|ref|transa[cç][aã]o|id)\s*[:#-]?\s*([A-Z0-9.-]{5,})/i);

  if (r) {
    return r[1].toUpperCase().replace(/\.$/, "");
  }

  return "AUTO-" + crypto
    .createHash("sha256")
    .update(`${numero}|${t}|${idMsg}`)
    .digest("hex")
    .slice(0, 24)
    .toUpperCase();
}

function extrairValor(texto) {
  const t = String(texto || "");

  const regras = [
    /Transferiste\s+([\d.,]+)\s*MT/i,
    /(?:valor|montante|amount)\s*[:=]?\s*(?:MZN|MT)?\s*([\d.,]+)/i,
    /(?:MZN|MT)\s*([\d.,]+)/i,
    /([\d.,]+)\s*(?:MZN|MT)\b/i
  ];

  for (const regra of regras) {
    const r = t.match(regra);

    if (r) {
      const valor = Number(
        r[1].replace(/\s/g, "").replace(",", ".")
      );

      if (Number.isFinite(valor) && valor > 0) {
        return valor;
      }
    }
  }

  return 0;
}

function identificarMetodo(texto) {
  const t = String(texto || "").toLowerCase();

  if (/mpesa|m-pesa|\bdl[0-9a-z]{5,}/i.test(t)) {
    return "M-Pesa";
  }

  if (/e-mola|emola|\bpp[0-9a-z]{5,}/i.test(t)) {
    return "e-Mola";
  }

  return "Não identificado";
}

function identificarDestinatario(texto) {
  const t = String(texto || "");

  // M-Pesa:
  // para 258845060515 - WALTER aos 4/12/26
  let d = t.match(
    /para\s+(\d{9,15})\s*-\s*(.+?)\s+a(?:o|os|s)\s/i
  );

  if (d) {
    return {
      numero: d[1],
      nome: d[2].trim()
    };
  }

  // E-Mola:
  // para conta 879914172, nome: MARIA ... as 05:55
  d = t.match(
    /para\s+conta\s+(\d{9,15})\s*,?\s*nome\s*:\s*(.+?)\s+(?:as|às)\s/i
  );

  if (d) {
    return {
      numero: d[1],
      nome: d[2].trim()
    };
  }

  // Outro formato E-Mola
  d = t.match(
    /para\s+(\d{9,15})\s*,?\s*nome\s*:\s*(.+?)(?:\.|$)/i
  );

  if (d) {
    return {
      numero: d[1],
      nome: d[2].trim()
    };
  }

  return {
    nome: "Não identificado",
    numero: ""
  };
}

function pareceComprovativo(texto) {
  return /confirmado|transferiste|mpesa|m-pesa|e-mola|emola|\b(?:DL|PP)[0-9A-Z.]{5,}\b|transa[cç][aã]o/i.test(
    String(texto || "")
  );
}

// ==========================================
// 7. SUPABASE
// ==========================================

async function supabase(tabela, op = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error("Supabase não está configurado.");
  }

  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/${tabela}${op.query || ""}`,
    {
      method: op.method || "GET",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        Prefer: op.prefer || "return=representation"
      },
      body: op.body ? JSON.stringify(op.body) : undefined
    }
  );

  const t = await r.text();

  let dados = [];

  try {
    dados = t ? JSON.parse(t) : [];
  } catch {
    dados = t;
  }

  if (!r.ok) {
    throw new Error(
      `Supabase ${r.status}: ${JSON.stringify(dados)}`
    );
  }

  return dados;
}

async function procurarPagamento(referencia) {
  const r = await supabase("pagamentos", {
    query:
      `?referencia=eq.${encodeURIComponent(referencia)}` +
      "&select=*&limit=1"
  });

  return r[0] || null;
}

async function procurarCliente(numero) {
  const r = await supabase("clientes", {
    query:
      `?whatsapp=eq.${encodeURIComponent(numero)}` +
      "&select=*&limit=1"
  });

  return r[0] || null;
}

// ==========================================
// 8. RECEBER COMPROVATIVO
// ==========================================

async function receberComprovativo(msg, jid, numeroCliente, texto) {
  const referencia = referenciaComprovativo(
    texto,
    numeroCliente,
    msg.key.id
  );

  const existente = await procurarPagamento(referencia);

  if (existente) {
    await sock.sendMessage(jid, {
      text:
        existente.estado === "aprovado"
          ? "⚠️ Este comprovativo já foi aprovado."
          : "⚠️ Este comprovativo já foi recebido e está pendente de verificação."
    });

    return;
  }

  const valor = extrairValor(texto);
  const metodo = identificarMetodo(texto);
  const dest = identificarDestinatario(texto);

  if (!valor || metodo === "Não identificado") {
    await sock.sendMessage(jid, {
      text:
        "⚠️ Não consegui identificar todos os dados do comprovativo.\n" +
        "Envia o texto completo da confirmação de pagamento."
    });

    return;
  }

  await supabase("pagamentos", {
    method: "POST",
    body: {
      referencia,
      metodo,
      valor,
      nome_destinatario: dest.nome,
      numero_destinatario: dest.numero,
      numero_cliente: numeroCliente,
      estado: "pendente",
      comprovativo_original: texto
    }
  });

  const confirmacao = `✅ *Comprovante detectado com sucesso* 🇲🇿

🔑 *Chave:* \`${referencia}\`
🗂️ *Valor:* ${valor.toFixed(2)} MT
🔖 *Nome do destinatário:* ${dest.nome}
☎️ *Destinatário:* ${dest.numero || "Não identificado"}
⏰ *Recebido em:* ${dataMaputo()}

🙏🏽 Obrigado por enviar o comprovativo`;

  await sock.sendMessage(jid, {
    text: confirmacao
  });

  const aviso = `🔔 *NOVO COMPROVATIVO RECEBIDO* 🇲🇿

👤 Cliente: ${numeroCliente}
💳 Método: ${metodo}
💰 Valor: ${valor.toFixed(2)} MT
🔑 Referência: ${referencia}

⚠️ Confirma o recebimento real antes de aprovar.

Responde a esta mensagem com:
.comprar 1GB

Ou utiliza:
.comprar 2GB ${referencia}`;

  await sock.sendMessage(jid, {
    text: aviso
  });

  // Aviso privado aos administradores adicionais
  for (const admin of ADMIN_NUMEROS) {
    if (admin === NUMERO_BOT) continue;

    await sock.sendMessage(
      `${admin}@s.whatsapp.net`,
      { text: aviso }
    ).catch(() => {});
  }

  console.log(
    "Comprovativo recebido:",
    referencia,
    metodo,
    valor,
    numeroCliente
  );
}

// ==========================================
// 9. APROVAR COMPRA
// ==========================================

async function aprovarCompra(msg, jid, numeroAdmin, mb, refIndicada = "") {
  const ctx = contextoDe(msg) || {};
  const citado = textoCitado(ctx.quotedMessage);

  if (!refIndicada && !ctx.quotedMessage) {
    await sock.sendMessage(jid, {
      text:
        "❌ Responde à mensagem do comprovativo ou da notificação com .comprar 1GB\n" +
        "Também podes usar .comprar 1GB REFERENCIA"
    });

    return;
  }

  let referencia = refIndicada.toUpperCase();

  if (!referencia && citado) {
    referencia = referenciaComprovativo(
      citado,
      "",
      ctx.stanzaId || ""
    );
  }

  let pagamento = referencia
    ? await procurarPagamento(referencia)
    : null;

  // Se responderes à notificação, procurar o número do cliente nela
  let numeroCliente = "";

  const clienteTexto = citado.match(
    /Cliente\s*:\s*(\d{9,15})/i
  );

  if (clienteTexto) {
    numeroCliente = clienteTexto[1];
  }

  // Se responderes diretamente ao comprovativo no grupo
  if (!numeroCliente) {
    numeroCliente = jidNumero(ctx.participant || "");
  }

  if (!pagamento && numeroCliente) {
    const pendentes = await supabase("pagamentos", {
      query:
        `?numero_cliente=eq.${encodeURIComponent(numeroCliente)}` +
        "&estado=eq.pendente&select=*&order=id.desc&limit=1"
    });

    pagamento = pendentes[0] || null;
  }

  if (!pagamento) {
    await sock.sendMessage(jid, {
      text: "❌ Não encontrei um comprovativo pendente para aprovar."
    });

    return;
  }

  if (pagamento.estado === "aprovado") {
    await sock.sendMessage(jid, {
      text: "⚠️ Este comprovativo já foi aprovado."
    });

    return;
  }

  if (comprasEmProcessamento.has(String(pagamento.id))) {
    await sock.sendMessage(jid, {
      text: "⏳ Esta compra já está a ser processada."
    });

    return;
  }

  comprasEmProcessamento.add(String(pagamento.id));

  try {
    const vendasExistentes = await supabase("vendas", {
      query:
        `?pagamento_id=eq.${pagamento.id}` +
        "&select=id&limit=1"
    });

    if (vendasExistentes.length) {
      await sock.sendMessage(jid, {
        text: "⚠️ Este pagamento já tem uma venda registada."
      });

      return;
    }

    // Reservar o pagamento para evitar duas aprovações simultâneas
    const reservado = await supabase("pagamentos", {
      method: "PATCH",
      query:
        `?id=eq.${pagamento.id}` +
        "&estado=eq.pendente",
      body: {
        estado: "processando"
      }
    });

    if (!reservado.length) {
      await sock.sendMessage(jid, {
        text: "⚠️ Este comprovativo já está a ser tratado ou foi aprovado."
      });

      return;
    }

    const numero = pagamento.numero_cliente;
    const agora = new Date().toISOString();
    const valor = Number(pagamento.valor || 0);

    const anterior = await procurarCliente(numero);

    let cliente;

    if (anterior) {
      const novoTotalMB =
        Number(anterior.total_mb || 0) + mb;

      const novoNumeroCompras =
        Number(anterior.total_compras || 0) + 1;

      const novoGasto =
        Number(anterior.total_gasto || 0) + valor;

      const atualizado = await supabase("clientes", {
        method: "PATCH",
        query: `?id=eq.${anterior.id}`,
        body: {
          total_compras: novoNumeroCompras,
          total_mb: novoTotalMB,
          total_gasto: novoGasto,
          ultima_compra: agora
        }
      });

      cliente = atualizado[0] || {
        ...anterior,
        total_compras: novoNumeroCompras,
        total_mb: novoTotalMB,
        total_gasto: novoGasto
      };
    } else {
      const criado = await supabase("clientes", {
        method: "POST",
        body: {
          whatsapp: numero,
          nome: numero,
          numero_receber: numero,
          total_compras: 1,
          total_mb: mb,
          total_gasto: valor,
          ultima_compra: agora
        }
      });

      cliente = criado[0];
    }

    if (!cliente || !cliente.id) {
      throw new Error("Não foi possível guardar o cliente.");
    }

    await supabase("vendas", {
      method: "POST",
      body: {
        cliente_id: cliente.id,
        pagamento_id: pagamento.id,
        valor_mt: valor,
        quantidade_mb: mb,
        destino: numero,
        estado: "aprovado"
      }
    });

    await supabase("pagamentos", {
      method: "PATCH",
      query: `?id=eq.${pagamento.id}`,
      body: {
        estado: "aprovado",
        aprovado_em: agora,
        aprovado_por: numeroAdmin
      }
    });

    // Estatísticas do cliente
    const totalMB = Number(cliente.total_mb || 0);
    const totalGasto = Number(cliente.total_gasto || 0);

    // Número de clientes registados
    const todosClientes = await supabase("clientes", {
      query: "?select=id&order=id.asc&limit=1000"
    });

    // Compras de hoje em hora de Maputo
    const inicioDia = new Date();
    inicioDia.setUTCHours(0, 0, 0, 0);
    inicioDia.setUTCHours(-2);

    const comprasHoje = await supabase("vendas", {
      query:
        `?cliente_id=eq.${cliente.id}` +
        `&criado_em=gte.${encodeURIComponent(inicioDia.toISOString())}` +
        "&select=id"
    });

    // Maior comprador
    const maiores = await supabase("clientes", {
      query:
        "?select=whatsapp,total_mb&order=total_mb.desc&limit=1"
    });

    const maiorMB = Number(maiores[0]?.total_mb || totalMB);

    const numeroComprador = cliente.id;
    const numeroClienteLimpo = limparNumero(numero);

    const mensagemFinal = `╭┉━─━┈─━┈━─━─━━┉⟐
┃ ✨ ʙʟᴇssᴇᴅ ᴄᴏᴍᴇʀᴄɪᴀʟ
┃ ✅ ᴄᴏᴍᴘʀᴀ ᴄᴏɴғɪʀᴍᴀᴅᴀ
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 👤 ɴᴏᴍᴇ: @${numeroClienteLimpo}
┃ 🔢 ᴄᴏᴍᴘʀᴀᴅᴏʀ ɴº: ${numeroComprador}
┃ 🛒 ᴄᴏᴍᴘʀᴀ ᴅᴏ ᴅɪᴀ: ${comprasHoje.length}ª compra
┃ 💰 ᴛᴏᴛᴀʟ ᴅᴇ ᴄᴏᴍᴘʀᴀ: ${formatarGB(totalMB)}
┃ 🏆 ᴍᴀɪᴏʀ ᴄᴏᴍᴘʀᴀᴅᴏʀ: ${formatarGB(maiorMB)}
┃ 💵 ᴄᴏʙʀᴀᴅᴏ: ${formatarMT(valor)}
┃ 💸 ᴛᴏᴛᴀʟ ǫᴜᴇ ɢᴀsᴛᴏᴜ: ${formatarMT(totalGasto)}
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 🌟 ᴏʙʀɪɢᴀᴅᴏ ᴘᴇʟᴀ ᴄᴏɴғɪᴀɴᴄ̧ᴀ!
┃ ✍️ ᴀssɪɴᴀᴅᴏ ᴘᴏʀ: Blessed
┃ 👨‍💼 ᴅʀ ᴅᴀ ᴇᴍᴘʀᴇsᴀ: Blessed Comercial
╰┉━─━┈─━┈━─━─━━┉⟐`;

    await sock.sendMessage(jid, {
      text: mensagemFinal,
      mentions: [`${numeroClienteLimpo}@s.whatsapp.net`]
    });

    await sock.sendMessage(
      `${numeroClienteLimpo}@s.whatsapp.net`,
      {
        text:
          `✅ *PAGAMENTO CONFIRMADO!*\n\n` +
          `Compra registada: ${mb} MB.\n\n` +
          `Obrigado por escolher a STARLINK COMERCIAL!`
      }
    ).catch(() => {});

    console.log(
      "Compra aprovada:",
      pagamento.referencia,
      numero,
      mb,
      valor
    );

  } catch (e) {
    console.error("Erro ao aprovar compra:", e.message);

    // Se a operação falhar, devolver o pagamento ao estado pendente.
    await supabase("pagamentos", {
      method: "PATCH",
      query:
        `?id=eq.${pagamento.id}` +
        "&estado=eq.processando",
      body: {
        estado: "pendente"
      }
    }).catch(() => {});

    await sock.sendMessage(jid, {
      text:
        "❌ Não foi possível concluir o registo da compra.\n" +
        "Verifica os logs do Railway e o Supabase antes de tentar novamente."
    });
  } finally {
    comprasEmProcessamento.delete(String(pagamento.id));
  }
}

// ==========================================
// 10. ADMINISTRAÇÃO DE GRUPOS E COMANDOS
// ==========================================

function adminDoGrupo(meta, id) {
  const participantes = meta.participants || [];

  const p = participantes.find(x =>
    jidNumero(x.id) === jidNumero(id) ||
    jidNumero(x.phoneNumber) === jidNumero(id)
  );

  return Boolean(p && p.admin);
}

async function executarAdmin(msg, jid, numero, texto) {
  const partes = texto.trim().split(/\s+/);
  const cmd = partes[0].toLowerCase();

  const say = t => sock.sendMessage(jid, { text: t });

  if (cmd === ".ban" || cmd === ".grupo") {
    if (!isGrupo(jid)) {
      await say("Este comando só funciona dentro de um grupo.");
      return;
    }

    const acao = (partes[1] || "").toLowerCase();

    if (
      cmd === ".grupo" &&
      acao !== "f" &&
      acao !== "a"
    ) {
      await say("Usa .grupo f para fechar ou .grupo a para abrir.");
      return;
    }

    try {
      const meta = await sock.groupMetadata(jid);

      if (!adminDoGrupo(meta, numero)) return;

      if (!adminDoGrupo(meta, sock.user?.id || NUMERO_BOT)) {
        await say("❌ Preciso de ser administrador do grupo.");
        return;
      }

      if (cmd === ".grupo") {
        await sock.groupSettingUpdate(
          jid,
          aca
