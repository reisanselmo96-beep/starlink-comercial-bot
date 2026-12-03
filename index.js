const http = require("http");
const fs = require("fs");
const pino = require("pino");
const QRCode = require("qrcode");
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require("@whiskeysockets/baileys");

// ===== CONFIGURAÇÃO =====
// Número do bot FIXO no código (Moçambique: 258 + 9 dígitos). Não depende do Render.
const NUMERO_BOT = "258871199047";
const norm = n => { n = String(n).replace(/\D/g, "").replace(/^00/, ""); if (n.length === 10 && n[0] === "0") n = n.slice(1); return n.length === 9 ? "258" + n : n; };
if (!/^258\d{9}$/.test(NUMERO_BOT)) { console.error("Número do bot inválido:", NUMERO_BOT); process.exit(1); }
console.log("Número do bot:", NUMERO_BOT);
const ADMIN_NUMEROS = (process.env.ADMIN_NUMEROS || NUMERO_BOT).split(",").map(norm).filter(Boolean);
const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";
const PORT = Number(process.env.PORT || 3000);
const SETUP_KEY = process.env.SETUP_KEY || "";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
if (!SUPABASE_URL || !SUPABASE_KEY) { console.error("Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY."); process.exit(1); }

// MB -> MT (tabela definida no pedido original)
const PRECOS = { 370: 10, 570: 15, 750: 20, 1024: 25, 1150: 30, 1300: 35, 1600: 40, 1800: 45, 2048: 50, 2150: 55, 2350: 60, 2580: 65, 2780: 70 };
const VIP_MB = 5120;

const TABELA = `𝐒𝐭𝐚𝐫𝐥𝐢𝐧𝐤 𝐂𝐨𝐦𝐞𝐫𝐜𝐢𝐚𝐥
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

const PAGAMENTO = `╭┉━─━┈─━┈━─━─━━┉⟐
┃ ✨ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
┃ 💳 ᴅᴀᴅᴏs ᴘᴀʀᴀ ᴘᴀɢᴀᴍᴇɴᴛᴏ
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 🔴 ᴍ-ᴘᴇsᴀ: 841281459
┃ 🟡 ᴇ-ᴍᴏʟᴀ: 871199047
┃ 👤 ᴛɪᴛᴜʟᴀʀ: Francisco
┃
┃ ✅ ᴇɴᴠɪᴀ ᴏ ᴄᴏᴍᴘʀᴏᴠᴀᴛɪᴠᴏ
┃ ᴀᴘᴏ́s ᴏ ᴘᴀɢᴀᴍᴇɴᴛᴏ.
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ ❤️ ᴏʙʀɪɢᴀᴅᴏ ᴘᴇʟᴀ ᴄᴏɴғɪᴀɴᴄ̧ᴀ!
┃ ✍️ ᴀssɪɴᴀᴅᴏ ᴘᴏʀ:
┃ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
╰┉━─━┈─━┈━─━─━━┉⟐`;

const processadas = new Set();
let estado = "a iniciar", codigoAtual = "", codigoEm = 0, qrAtual = "";
const USAR_CODIGO = process.env.USAR_QR !== "1"; // por defeito usa CÓDIGO; USAR_QR=1 usa QR

// ===== SERVIDOR (Render) =====
http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  if (u.pathname === "/codigo" && SETUP_KEY && u.searchParams.get("k") === SETUP_KEY) {
    let corpo = "Sem QR nem código ativo.";
    if (qrAtual) { try { corpo = `Abre esta página noutro aparelho e lê o QR no WhatsApp:<br><img style="width:80%;max-width:360px;background:#fff" src="${await QRCode.toDataURL(qrAtual, { margin: 2, width: 400 })}">`; } catch {} }
    else if (codigoAtual && Date.now() - codigoEm < 120000) corpo = "Código gerado para o número <b>" + NUMERO_BOT + "</b>:<br><b style='font-size:44px'>" + codigoAtual + "</b>";
    return res.end(`<meta http-equiv="refresh" content="4"><meta name="viewport" content="width=device-width"><body style="font:20px system-ui;text-align:center;padding:20px"><p>Estado: <b>${estado}</b></p><p>${corpo}</p>`);
  }
  res.end("STARLINK COMERCIAL - BOT ONLINE");
}).listen(PORT, "0.0.0.0", () => console.log("Servidor ativo na porta " + PORT));

// ===== SUPABASE =====
async function sb(tabela, metodo = "GET", filtros = {}, dados = null) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filtros)) p.set(k, String(v));
  if (!p.has("select")) p.set("select", "*");
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabela}?${p}`, {
    method: metodo,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: dados !== null ? JSON.stringify(dados) : undefined
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`Supabase ${tabela}: ${r.status} ${t}`);
  return t ? JSON.parse(t) : [];
}
const sbBuscar = (t, f) => sb(t, "GET", f);
const sbInserir = async (t, d) => (await sb(t, "POST", {}, d))[0];
const sbAtualizar = (t, f, d) => sb(t, "PATCH", f, d);

// ===== AUXILIARES =====
const limpar = (v = "") => String(v).split("@")[0].split(":")[0].replace(/\D/g, "");
const ehGrupo = j => Boolean(j && j.endsWith("@g.us"));

function textoDe(m) {
  if (!m) return "";
  if (m.ephemeralMessage?.message) return textoDe(m.ephemeralMessage.message);
  if (m.viewOnceMessage?.message) return textoDe(m.viewOnceMessage.message);
  if (m.viewOnceMessageV2?.message) return textoDe(m.viewOnceMessageV2.message);
  return (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || "").trim();
}
function contexto(msg) {
  const m = msg.message || {};
  return m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || m.videoMessage?.contextInfo || m.documentMessage?.contextInfo || {};
}

// Reconhece M-Pesa (DL ou "Confirmado ...") e e-Mola (PP)
function extrairComprovativo(t) {
  const conf = t.match(/Confirmado\s+([A-Z0-9.]+?)\./i);
  const ref = conf ? conf[1] : (t.match(/\b(?:DL|PP)[0-9A-Z.]{5,}\b/i) || [])[0];
  if (!ref) return null;
  const val = t.match(/Transferiste\s+([\d.,]+)\s*MT/i) || t.match(/(\d+(?:[.,]\d+)?)\s*(?:MT|MZN)/i);
  if (!val) return null;
  const dest = t.match(/para\s+(\d{9,15})\s*-\s*(.+?)\s+aos?\s/i);
  const nums = [...new Set(t.match(/\b8[2-7]\d{7}\b/g) || [])];
  const dataHora = (t.match(/\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}.{0,12}?\d{1,2}:\d{2}(?::\d{2})?/) || [])[0] || "";
  const rnum = dest ? dest[1] : (nums[0] || "");
  return {
    referencia: ref.toUpperCase().replace(/\.$/, ""),
    metodo: /^PP/i.test(ref) ? "e-Mola" : "M-Pesa",
    valor: Number(val[1].replace(",", ".")),
    titular: dest ? dest[2].trim() : ((t.match(/(?:para|nome|destinat[aá]rio)[:\s]+([A-Za-zÀ-ÿ ]{3,40})/i) || [])[1] || "").trim() || "Não identificado",
    destino: rnum || "Não identificado",
    dataHora,
    receber: nums.find(n => n !== rnum) || ""
  };
}

async function numeroCliente(sock, grupo, jid) {
  try {
    const meta = await sock.groupMetadata(grupo);
    const p = meta.participants.find(x => x.id === jid);
    if (p?.phoneNumber) return limpar(p.phoneNumber);
  } catch (e) { console.log("Erro participante:", e.message); }
  return limpar(jid);
}

async function eAdminAutorizado(sock, grupo, msg) {
  if (!ehGrupo(grupo)) return false;
  const autor = msg.key.fromMe ? NUMERO_BOT : limpar(msg.key.participant || "");
  if (!ADMIN_NUMEROS.includes(autor)) return false;
  try {
    const meta = await sock.groupMetadata(grupo);
    const p = meta.participants.find(x => limpar(x.id) === autor || limpar(x.phoneNumber) === autor);
    return Boolean(p && (p.admin === "admin" || p.admin === "superadmin"));
  } catch (e) { console.log("Erro admin:", e.message); return false; }
}

// ===== DADOS =====
async function registarComprovativo(d, cliente, original) {
  const ex = await sbBuscar("pagamentos", { referencia: `eq.${d.referencia}`, limit: "1" });
  if (ex.length) return { duplicado: true };
  try {
    await sbInserir("pagamentos", { referencia: d.referencia, metodo: d.metodo, valor: d.valor, nome_destinatario: d.titular, numero_destinatario: d.destino, numero_cliente: cliente, estado: "pendente", comprovativo_original: original });
  } catch (e) { if (/duplicate|unique|23505/i.test(e.message)) return { duplicado: true }; throw e; }
  return { duplicado: false };
}

async function clienteOuCriar(numero, nome) {
  const f = await sbBuscar("clientes", { whatsapp: `eq.${numero}`, limit: "1" });
  if (f.length) return f[0];
  return sbInserir("clientes", { whatsapp: numero, nome: nome || numero, numero_receber: numero, total_compras: 0, total_mb: 0, total_gasto: 0 });
}

async function atualizarTotais(id) {
  const v = await sbBuscar("vendas", { cliente_id: `eq.${id}`, estado: "eq.confirmado" });
  const totalMB = v.reduce((s, x) => s + Number(x.quantidade_mb || 0), 0);
  const totalGasto = v.reduce((s, x) => s + Number(x.valor_mt || 0), 0);
  await sbAtualizar("clientes", { id: `eq.${id}` }, { total_compras: v.length, total_mb: totalMB, total_gasto: totalGasto, ultima_compra: new Date().toISOString() });
  return { totalCompras: v.length, totalMB, totalGasto };
}

async function aprovarCompra(referencia, mb, admin) {
  const ps = await sbBuscar("pagamentos", { referencia: `eq.${referencia}`, limit: "1" });
  if (!ps.length) throw new Error("Comprovativo não encontrado.");
  const p = ps[0];
  if (p.estado === "aprovado") throw new Error("Este pagamento já foi aprovado.");
  const numero = limpar(p.numero_cliente), preco = PRECOS[mb];
  if (!numero) throw new Error("Número do cliente não encontrado.");
  if (!preco) throw new Error("Pacote não encontrado na tabela.");
  if (Number(p.valor) < preco) throw new Error(`Pagamento insuficiente. Recebido: ${p.valor}MT. Necessário: ${preco}MT.`);
  const ve = await sbBuscar("vendas", { pagamento_id: `eq.${p.id}`, limit: "1" });
  if (ve.length) throw new Error("Este comprovativo já tem uma venda registada.");
  const c = await clienteOuCriar(numero, numero);
  await sbInserir("vendas", { cliente_id: c.id, pagamento_id: p.id, valor_mt: preco, quantidade_mb: mb, destino: numero, estado: "confirmado" });
  await sbAtualizar("pagamentos", { id: `eq.${p.id}` }, { estado: "aprovado", aprovado_em: new Date().toISOString(), aprovado_por: admin });
  return { numero, totais: await atualizarTotais(c.id) };
}

const listar = (extra = {}) => sbBuscar("clientes", { select: "whatsapp,nome,total_compras,total_mb,total_gasto", order: "total_mb.desc", limit: "30", ...extra });

function paraMB(v) {
  const t = String(v).toLowerCase().replace(/\s/g, "");
  if (t.endsWith("gb")) { const n = Number(t.slice(0, -2)); return Number.isFinite(n) ? Math.round(n * 1024) : null; }
  if (t.endsWith("mb")) { const n = Number(t.slice(0, -2)); return Number.isFinite(n) ? n : null; }
  const n = Number(t); return Number.isFinite(n) ? n : null;
}

// ===== MENSAGENS =====
async function processar(sock, msg) {
  const g = msg.key.remoteJid;
  if (!g || g === "status@broadcast") return;
  const texto = textoDe(msg.message);
  if (!texto) return;
  const cmd = texto.trim().toLowerCase();
  const fromMe = Boolean(msg.key.fromMe);
  const ctx = contexto(msg);
  const say = t => sock.sendMessage(g, { text: t });

  const cmdAdmin = /^\.(ban|grupo|compra|comprar)\b/.test(cmd) || [".clientes", ".vip", ".relatorio"].includes(cmd);
  if (fromMe && !cmdAdmin && cmd !== "tabela" && cmd !== "pagamento") return;

  if (cmd === "tabela" && ehGrupo(g)) return void (await say(TABELA));
  if (cmd === "pagamento" && ehGrupo(g)) return void (await say(PAGAMENTO));

  // Comprovativo
  if (!fromMe && ehGrupo(g)) {
    const d = extrairComprovativo(texto);
    if (d) {
      try {
        const cli = await numeroCliente(sock, g, msg.key.participant || "");
        d.receber = d.receber || cli;
        const r = await registarComprovativo(d, d.receber, texto);
        if (r.duplicado) return void (await say("⚠️ Este comprovativo já foi recebido anteriormente."));
        await say(`✅ Comprovante detectado com sucesso 🇲🇿\n\n🔑 Chave: ${d.referencia}\n🗂️ Valor: ${d.valor} MT\n🔖 Nome do destinatário: ${d.titular}\n☎️ Destinatário: ${d.destino}\n⏰ Recebido em: ${d.dataHora || "—"}\n🧿 Número a receber: ${d.receber}\n\n🙏🏽 Obrigado por enviar o comprovativo.`);
      } catch (e) { console.error("Comprovativo:", e.message); await say("❌ Não foi possível registar o comprovativo. Contacte o administrador."); }
      return;
    }
  }

  if (!cmdAdmin) return;
  if (!(await eAdminAutorizado(sock, g, msg))) {
    if (fromMe) await say("❌ Não foi possível confirmar as permissões de administrador.");
    return;
  }

  if (cmd === ".grupo f") { try { await sock.groupSettingUpdate(g, "announcement"); await say("🔒 Grupo fechado. Apenas administradores podem enviar mensagens."); } catch { await say("❌ Não consegui fechar o grupo. Sou administrador?"); } return; }
  if (cmd === ".grupo a") { try { await sock.groupSettingUpdate(g, "not_announcement"); await say("🔓 Grupo aberto. Todos podem enviar mensagens."); } catch { await say("❌ Não consegui abrir o grupo. Sou administrador?"); } return; }

  if (cmd === ".ban") {
    const alvo = ctx.mentionedJid?.[0] || ctx.participant;
    if (!alvo) return void (await say("⚠️ Responde à mensagem do membro (ou menciona-o) com .ban"));
    try {
      const meta = await sock.groupMetadata(g);
      const p = meta.participants.find(x => x.id === alvo || limpar(x.id) === limpar(alvo));
      if (p?.admin) return void (await say("⚠️ Não posso remover administradores."));
      await sock.groupParticipantsUpdate(g, [alvo], "remove");
      await say("✅ Membro removido do grupo.");
    } catch { await say("❌ Não foi possível remover o membro."); }
    return;
  }

  if (/^\.compra/.test(cmd)) {
    const pacote = texto.trim().split(/\s+/)[1];
    if (!pacote) return void (await say("⚠️ Usa: .compra 1gb\nExemplo: .compra 750mb"));
    if (!ctx.quotedMessage) return void (await say("⚠️ Responde diretamente à mensagem do comprovativo com .compra 1gb"));
    const mb = paraMB(pacote);
    if (!mb || !PRECOS[mb]) return void (await say("❌ Pacote inválido. Consulta a tabela de preços."));
    try {
      const d = extrairComprovativo(textoDe(ctx.quotedMessage));
      if (!d) return void (await say("❌ Não consegui ler o comprovativo respondido."));
      const admin = fromMe ? NUMERO_BOT : limpar(msg.key.participant || "");
      const r = await aprovarCompra(d.referencia, mb, admin);
      await say(`✅ COMPRA CONFIRMADA!\n\n📱 Cliente: ${r.numero}\n📦 Pacote: ${mb}MB (${(mb / 1024).toFixed(2)}GB)\n💰 Valor: ${PRECOS[mb]}MT\n\n📊 HISTÓRICO DO CLIENTE\n🛒 Compras: ${r.totais.totalCompras}\n📦 Total comprado: ${r.totais.totalMB}MB\n💵 Total gasto: ${r.totais.totalGasto.toFixed(2)}MT\n\n` + (r.totais.totalMB >= VIP_MB ? "🌟 CLIENTE VIP!" : "Obrigado por comprar na STARLINK COMERCIAL!"));
    } catch (e) { console.error("Compra:", e.message); await say("❌ Erro ao aprovar compra:\n" + e.message); }
    return;
  }

  if (cmd === ".clientes" || cmd === ".vip") {
    try {
      const vip = cmd === ".vip";
      const cs = await listar(vip ? { total_mb: `gte.${VIP_MB}`, limit: "50" } : {});
      if (!cs.length) return void (await say(vip ? "Ainda não existem clientes VIP." : "Ainda não existem clientes registados."));
      await say((vip ? "🌟 CLIENTES VIP\n\n" : "📋 CLIENTES\n\n") + cs.map((c, i) => `${i + 1}. ${c.nome || "Cliente"}\n📱 ${c.whatsapp}\n📦 ${c.total_mb}MB\n🛒 ${c.total_compras} compras\n💰 ${Number(c.total_gasto).toFixed(2)}MT`).join("\n\n"));
    } catch { await say("❌ Erro ao consultar clientes."); }
    return;
  }

  if (cmd === ".relatorio") {
    try {
      const cs = await sbBuscar("clientes", { select: "id,total_mb" });
      const vs = await sbBuscar("vendas", { select: "valor_mt,quantidade_mb", estado: "eq.confirmado" });
      await say(`📊 RELATÓRIO STARLINK COMERCIAL\n\n👥 Clientes: ${cs.length}\n🌟 VIP: ${cs.filter(c => Number(c.total_mb) >= VIP_MB).length}\n🛒 Compras: ${vs.length}\n📦 Total vendido: ${vs.reduce((s, v) => s + Number(v.quantidade_mb || 0), 0)}MB\n💰 Total faturado: ${vs.reduce((s, v) => s + Number(v.valor_mt || 0), 0).toFixed(2)}MT`);
    } catch { await say("❌ Erro ao gerar relatório."); }
  }
}

// ===== LIGAÇÃO WHATSAPP =====
let socketAtual = null, agendado = false;
function agendar(ms) { if (agendado) return; agendado = true; setTimeout(() => { agendado = false; iniciarBot().catch(e => { console.error("Erro ao iniciar:", e.message); agendar(10000); }); }, ms); }

async function iniciarBot() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  let version; try { ({ version } = await fetchLatestBaileysVersion()); } catch {}
  const sock = makeWASocket({ version, auth: state, logger: pino({ level: "silent" }), printQRInTerminal: false, browser: ["Ubuntu", "Chrome", "22.04.4"], markOnlineOnConnect: false, syncFullHistory: false });
  socketAtual = sock;
  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async u => {
    if (socketAtual !== sock) return;
    const { connection, lastDisconnect, qr } = u;
    if (qr && !state.creds.registered && !USAR_CODIGO) { qrAtual = qr; if (!USAR_CODIGO) estado = "à espera do QR"; }
    if (USAR_CODIGO && qr && !state.creds.registered && Date.now() - codigoEm > 90000) {
      codigoEm = Date.now();
      try { const c = await sock.requestPairingCode(NUMERO_BOT); codigoAtual = c.match(/.{1,4}/g).join("-"); estado = "à espera do código"; console.log("CÓDIGO DE LIGAÇÃO:", codigoAtual); }
      catch (e) { codigoEm = 0; console.error("Erro no código:", e.message); }
    }
    if (connection === "connecting") estado = "a ligar";
    if (connection === "open") { estado = "ligado ✅"; codigoAtual = ""; qrAtual = ""; console.log("✅ WHATSAPP ASSOCIADO! Bot online."); }
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      estado = "desligado (" + code + ")"; console.log("Ligação encerrada:", code); socketAtual = null;
      if (code === DisconnectReason.loggedOut) { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); codigoEm = 0; return agendar(3000); }
      if (code === DisconnectReason.connectionReplaced) { console.log("Outra instância usa este número. Parado."); return; }
      agendar(code === DisconnectReason.restartRequired ? 1000 : 10000);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify" || socketAtual !== sock) return;
    for (const msg of messages) {
      const id = msg.key.id;
      if (processadas.has(id)) continue;
      processadas.add(id);
      if (processadas.size > 2000) processadas.clear();
      try { await processar(sock, msg); } catch (e) { console.error("Erro na mensagem:", e.message); }
    }
  });
}

iniciarBot().catch(e => { console.error("Erro ao iniciar:", e.message); agendar(10000); });
    
