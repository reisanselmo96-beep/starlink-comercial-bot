const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
const pino = require("pino");
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require("@whiskeysockets/baileys");

// ===== CONFIGURAÇÃO =====
function limparNumero(n) { return String(n || "").replace(/@s\.whatsapp\.net|@lid/g, "").replace(/\D/g, ""); }
const NUMERO_BOT = limparNumero(process.env.NUMERO_BOT || "258871199047");
const ADMIN_NUMEROS = (process.env.ADMIN_NUMEROS || NUMERO_BOT).split(",").map(limparNumero).filter(Boolean);
const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";
const PORT = Number(process.env.PORT || 3000);
const SETUP_KEY = process.env.SETUP_KEY || "";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const VIP_MB = 5120;

let sock = null, estado = "a iniciar", codigo = "", codigoEm = 0;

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

// ===== SERVIDOR =====
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  if (u.pathname === "/codigo" && SETUP_KEY && u.searchParams.get("k") === SETUP_KEY) {
    const ativo = codigo && Date.now() - codigoEm < 180000;
    return res.end(`<meta http-equiv="refresh" content="4"><meta name="viewport" content="width=device-width"><body style="font:22px system-ui;text-align:center;padding:24px"><p>Número: <b>${NUMERO_BOT}</b></p><p>Estado: <b>${estado}</b></p><p>${ativo ? "Código:<br><b style='font-size:46px'>" + codigo + "</b>" : "Sem código ativo."}</p>`);
  }
  res.end("STARLINK COMERCIAL - BOT ONLINE");
}).listen(PORT, "0.0.0.0", () => console.log("Servidor ativo na porta " + PORT));

// ===== FUNÇÕES GERAIS =====
const jidNumero = jid => (jid ? limparNumero(String(jid).split("@")[0].split(":")[0]) : "");
const isGrupo = jid => Boolean(jid && jid.endsWith("@g.us"));
const isAdmin = n => ADMIN_NUMEROS.includes(limparNumero(n));
const formatarMT = v => `${Number(v || 0).toFixed(2)} MT`;

function extrairTexto(msg) {
  let m = msg.message || {};
  m = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m;
  return (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || "").trim();
}
function contextoDe(msg) {
  const m = msg.message || {};
  return m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || m.videoMessage?.contextInfo || m.documentMessage?.contextInfo || null;
}
function textoCitado(q) {
  return q ? (q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || q.videoMessage?.caption || q.documentMessage?.caption || "").trim() : "";
}
function converterQuantidade(v) {
  const m = String(v || "").toLowerCase().replace(",", ".").trim().match(/^(\d+(?:\.\d+)?)\s*(gb|g|mb|m)$/);
  if (!m) return 0;
  const q = Number(m[1]);
  if (!Number.isFinite(q) || q <= 0) return 0;
  return Math.round(m[2] === "gb" || m[2] === "g" ? q * 1024 : q);
}

// Referência M-Pesa (DL) / e-Mola (PP) ou "Confirmado XXXX."; sem referência fica AUTO-… (revisão manual)
function referenciaComprovativo(texto, numero, idMsg = "") {
  const t = String(texto || "");
  const r = t.match(/Confirmado\s+([A-Z0-9.]{5,}?)\./i) || t.match(/\b((?:DL|PP)[0-9A-Z.]{5,})\b/i) ||
    t.match(/(?:refer[eê]ncia|ref|transa[cç][aã]o|id)\s*[:#-]?\s*([A-Z0-9-]{5,})/i);
  if (r) return r[1].toUpperCase().replace(/\.$/, "");
  return "AUTO-" + crypto.createHash("sha256").update(`${numero}|${t}|${idMsg}`).digest("hex").slice(0, 24).toUpperCase();
}
function extrairValor(texto) {
  const t = String(texto || "");
  for (const re of [/Transferiste\s+([\d.,]+)\s*MT/i, /(?:valor|montante|amount)\s*[:=]?\s*(?:MZN|MT)?\s*([\d.,]+)/i, /(?:MZN|MT)\s*([\d.,]+)/i, /([\d.,]+)\s*(?:MZN|MT)\b/i]) {
    const r = t.match(re);
    if (r) { const v = Number(r[1].replace(/\s/g, "").replace(",", ".")); if (Number.isFinite(v) && v > 0) return v; }
  }
  return 0;
}
function identificarMetodo(texto) {
  const t = String(texto || "").toLowerCase();
  if (/mpesa|m-pesa|\bdl[0-9a-z]{5,}/i.test(t)) return "M-Pesa";
  if (/e-mola|emola|\bpp[0-9a-z]{5,}/i.test(t)) return "e-Mola";
  return "Não identificado";
}
function identificarDestinatario(texto) {
  const d = String(texto || "").match(/para\s+(\d{9,15})\s*-\s*(.+?)\s+aos?\s/i);
  if (d) return { numero: d[1], nome: d[2].trim() };
  const m = identificarMetodo(texto);
  if (m === "M-Pesa") return { nome: "Não identificado", numero: "841281459" };
  if (m === "e-Mola") return { nome: "Francisco", numero: "871199047" };
  return { nome: "Não identificado", numero: "" };
}

// ===== SUPABASE =====
async function supabase(tabela, o = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error("Supabase não está configurado no Render.");
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabela}${o.query || ""}`, {
    method: o.method || "GET",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: o.prefer || "return=representation" },
    body: o.body ? JSON.stringify(o.body) : undefined
  });
  const t = await r.text();
  let d = []; try { d = t ? JSON.parse(t) : []; } catch { d = t; }
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${JSON.stringify(d)}`);
  return d;
}
const procurarPagamento = async ref => (await supabase("pagamentos", { query: `?referencia=eq.${encodeURIComponent(ref)}&select=*&limit=1` }))[0] || null;
const procurarCliente = async n => (await supabase("clientes", { query: `?whatsapp=eq.${encodeURIComponent(n)}&select=*&limit=1` }))[0] || null;

// ===== COMPROVATIVOS =====
async function receberComprovativo(msg, jid, numeroCliente, texto) {
  const referencia = referenciaComprovativo(texto, numeroCliente, msg.key.id);
  const existente = await procurarPagamento(referencia);
  if (existente) {
    return void (await sock.sendMessage(jid, { text: existente.estado === "aprovado" ? "⚠️ Este comprovativo já foi aprovado." : "⚠️ Este comprovativo já foi recebido e está pendente de verificação." }));
  }
  const valor = extrairValor(texto), metodo = identificarMetodo(texto), dest = identificarDestinatario(texto);
  try {
    await supabase("pagamentos", { method: "POST", body: { referencia, metodo, valor, nome_destinatario: dest.nome, numero_destinatario: dest.numero, numero_cliente: numeroCliente, estado: "pendente", comprovativo_original: texto } });
  } catch (e) {
    if (/duplicate|unique|23505/i.test(e.message)) return void (await sock.sendMessage(jid, { text: "⚠️ Este comprovativo já foi recebido." }));
    throw e;
  }
  await sock.sendMessage(jid, { text: `✅ Comprovante detectado com sucesso 🇲🇿\n\n🔑 Chave: ${referencia}\n🗂️ Valor: ${valor ? valor + " MT" : "a confirmar"}\n🔖 Nome do destinatário: ${dest.nome}\n☎️ Destinatário: ${dest.numero || "—"}\n⏰ Recebido em: ${new Date().toLocaleString("pt-PT", { timeZone: "Africa/Maputo" })}\n🧿 Número a receber: ${numeroCliente}\n\n🙏🏽 Obrigado por enviar o comprovativo.` });
  const aviso = `🔔 *NOVO COMPROVATIVO*\n\nCliente: ${numeroCliente}\nMétodo: ${metodo}\nValor identificado: ${formatarMT(valor)}\nReferência: ${referencia}\n\nConfirma o recebimento real e responde a esta mensagem com:\n.compra 2gb\nou escreve: .compra 2gb ${referencia}`;
  for (const a of ADMIN_NUMEROS) {
    const aj = `${a}@s.whatsapp.net`;
    if (aj !== jid) await sock.sendMessage(aj, { text: aviso }).catch(() => {});
  }
}

async function aprovarCompra(msg, jid, numeroAdmin, mb, refIndicada = "") {
  const ctx = contextoDe(msg) || {};
  if (!refIndicada && !ctx.quotedMessage) return void (await sock.sendMessage(jid, { text: "❌ Responde ao comprovativo (ou à notificação) com .compra 2gb\nou usa .compra 2gb REFERENCIA" }));
  const numeroCliente = jidNumero(ctx.participant || jid);
  let pagamento = await procurarPagamento(refIndicada ? refIndicada.toUpperCase() : referenciaComprovativo(textoCitado(ctx.quotedMessage), numeroCliente, ctx.stanzaId));
  if (!pagamento && !refIndicada) {
    pagamento = (await supabase("pagamentos", { query: `?numero_cliente=eq.${encodeURIComponent(numeroCliente)}&estado=eq.pendente&select=*&order=id.desc&limit=1` }))[0] || null;
  }
  if (!pagamento) return void (await sock.sendMessage(jid, { text: "❌ Não encontrei um comprovativo pendente deste cliente." }));
  if (pagamento.estado === "aprovado") return void (await sock.sendMessage(jid, { text: "⚠️ Este pagamento já foi aprovado." }));
  const ja = await supabase("vendas", { query: `?pagamento_id=eq.${pagamento.id}&select=id&limit=1` });
  if (ja.length) return void (await sock.sendMessage(jid, { text: "⚠️ Este pagamento já tem uma venda registada." }));

  const num = pagamento.numero_cliente, agora = new Date().toISOString(), valor = Number(pagamento.valor || 0);
  const cliente = await procurarCliente(num);
  let c;
  if (cliente) {
    const r = await supabase("clientes", { method: "PATCH", query: `?id=eq.${cliente.id}`, body: { total_compras: Number(cliente.total_compras || 0) + 1, total_mb: Number(cliente.total_mb || 0) + mb, total_gasto: Number(cliente.total_gasto || 0) + valor, ultima_compra: agora } });
    c = r[0] || { ...cliente, total_mb: Number(cliente.total_mb || 0) + mb };
  } else {
    c = (await supabase("clientes", { method: "POST", body: { whatsapp: num, nome: num, numero_receber: num, total_compras: 1, total_mb: mb, total_gasto: valor, ultima_compra: agora } }))[0];
  }
  await supabase("vendas", { method: "POST", body: { cliente_id: c.id, pagamento_id: pagamento.id, valor_mt: valor, quantidade_mb: mb, destino: num, estado: "aprovado" } });
  await supabase("pagamentos", { method: "PATCH", query: `?id=eq.${pagamento.id}`, body: { estado: "aprovado", aprovado_em: agora, aprovado_por: numeroAdmin } });

  const totalMB = Number(c.total_mb || 0);
  await sock.sendMessage(jid, { text: `✅ *COMPRA APROVADA!*\n\nCliente: ${num}\nQuantidade: ${mb} MB\nValor: ${formatarMT(valor)}\nTotal acumulado: ${totalMB} MB\nVIP: ${totalMB >= VIP_MB ? "SIM ⭐" : "NÃO"}\n\nA venda foi registada no sistema.` });
  await sock.sendMessage(`${num}@s.whatsapp.net`, { text: `✅ *PAGAMENTO CONFIRMADO!*\n\nCompra registada: ${mb} MB.\n\nObrigado por escolher a STARLINK COMERCIAL!` }).catch(() => {});
}

// ===== COMANDOS ADMINISTRATIVOS =====
const adminDoGrupo = (meta, id) => { const p = meta.participants.find(x => jidNumero(x.id) === jidNumero(id) || jidNumero(x.phoneNumber) === jidNumero(id)); return Boolean(p && p.admin); };

async function executarAdmin(msg, jid, numero, texto) {
  const partes = texto.trim().split(/\s+/), cmd = partes[0].toLowerCase();
  const say = t => sock.sendMessage(jid, { text: t });

  if (cmd === ".ban" || cmd === ".grupo") {
    if (!isGrupo(jid)) return void (await say("Este comando só funciona dentro de um grupo."));
    const acao = (partes[1] || "").toLowerCase();
    if (cmd === ".grupo" && acao !== "f" && acao !== "a") return void (await say("Usa .grupo f para fechar ou .grupo a para abrir."));
    try {
      const meta = await sock.groupMetadata(jid);
      if (!adminDoGrupo(meta, numero)) return;                                       // quem envia tem de ser admin do grupo
      if (!adminDoGrupo(meta, sock.user?.id || NUMERO_BOT)) return void (await say("❌ Preciso de ser administrador do grupo."));
      if (cmd === ".grupo") {
        await sock.groupSettingUpdate(jid, acao === "f" ? "announcement" : "not_announcement");
        return void (await say(acao === "f" ? "🔒 Grupo fechado. Apenas administradores podem enviar mensagens." : "🔓 Grupo aberto. Todos podem enviar mensagens."));
      }
      const ctx = contextoDe(msg) || {};
      const alvo = ctx.mentionedJid?.[0] || ctx.participant;
      if (!alvo) return void (await say("Responde à mensagem do membro (ou menciona-o) com .ban"));
      if (jidNumero(alvo) === NUMERO_BOT || adminDoGrupo(meta, alvo)) return void (await say("⚠️ Não posso remover administradores."));
      await sock.groupParticipantsUpdate(jid, [alvo], "remove");
      await say(`🚫 O membro ${jidNumero(alvo)} foi removido do grupo.`);
    } catch (e) { console.error("Erro no grupo:", e.message); await say("❌ Não foi possível executar o comando no grupo."); }
    return;
  }

  if (cmd === ".compra" || cmd === ".comprar") {
    const mb = converterQuantidade(partes[1]);
    if (!mb) return void (await say("Usa, por exemplo: .compra 2gb ou .compra 400mb"));
    return void (await aprovarCompra(msg, jid, numero, mb, partes[2] || ""));
  }

  if (cmd === ".clientes") {
    const cs = await supabase("clientes", { query: "?select=*&order=total_gasto.desc&limit=50" });
    if (!cs.length) return void (await say("Ainda não existem clientes registados."));
    return void (await say("*📋 LISTA DE CLIENTES*\n\n" + cs.map((c, i) => `${i + 1}. ${c.whatsapp}\nCompras: ${c.total_compras}\nInternet: ${c.total_mb} MB\nGasto: ${formatarMT(c.total_gasto)}`).join("\n\n")));
  }

  if (cmd === ".vip") {
    const cs = await supabase("clientes", { query: `?total_mb=gte.${VIP_MB}&select=*&order=total_mb.desc` });
    if (!cs.length) return void (await say("Ainda não existem clientes VIP."));
    return void (await say("*⭐ CLIENTES VIP — 5 GB OU MAIS*\n\n" + cs.map((c, i) => `${i + 1}. ⭐ ${c.whatsapp} — ${c.total_mb} MB`).join("\n")));
  }

  if (cmd === ".relatorio") {
    const ps = await supabase("pagamentos", { query: "?estado=eq.aprovado&select=valor" });
    const vs = await supabase("vendas", { query: "?estado=eq.aprovado&select=quantidade_mb" });
    const cs = await supabase("clientes", { query: "?select=id" });
    return void (await say(`📊 *RELATÓRIO STARLINK COMERCIAL*\n\nClientes registados: ${cs.length}\nVendas aprovadas: ${vs.length}\nInternet vendida: ${vs.reduce((s, v) => s + Number(v.quantidade_mb || 0), 0)} MB\nTotal recebido: ${formatarMT(ps.reduce((s, p) => s + Number(p.valor || 0), 0))}`));
  }
  // outros comandos: ignorados
}

// ===== PROCESSAR MENSAGENS =====
async function processar(msg) {
  if (!msg.message) return;
  const jid = msg.key.remoteJid;
  if (!jid || jid === "status@broadcast") return;
  const fromMe = Boolean(msg.key.fromMe);
  const texto = extrairTexto(msg);
  const numero = fromMe ? NUMERO_BOT : jidNumero(msg.key.participantAlt || msg.key.participant || (jid.endsWith("@lid") ? msg.key.remoteJidAlt : "") || jid);
  const cmd = texto.trim().toLowerCase();

  if (cmd === "tabela") return void (await sock.sendMessage(jid, { text: TABELA }));
  if (cmd === "pagamento") return void (await sock.sendMessage(jid, { text: PAGAMENTO }));

  if (texto.startsWith(".")) {
    if (!isAdmin(numero)) return;                                                    // ignora quem não é admin
    try { await executarAdmin(msg, jid, numero, texto); }
    catch (e) { console.error("Erro no comando:", e.message); await sock.sendMessage(jid, { text: "❌ Erro ao executar o comando. Vê os logs do Render." }); }
    return;
  }

  if (fromMe || isGrupo(jid)) return;                                                // comprovativos só no privado, de clientes
  const m = msg.message;
  const anexo = Boolean(m.imageMessage || m.documentMessage);
  const parece = /confirmado|mpesa|m-pesa|e-mola|emola|\b(?:DL|PP)[0-9A-Z.]{5,}\b|transa[cç][aã]o/i.test(texto);
  if (parece || anexo) await receberComprovativo(msg, jid, numero, texto);
}

// ===== LIGAÇÃO AO WHATSAPP =====
let agendado = false;
function reiniciar(ms) { if (agendado) return; agendado = true; setTimeout(() => { agendado = false; iniciar().catch(e => { console.error("Erro:", e.message); reiniciar(10000); }); }, ms); }

async function iniciar() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  let version; try { ({ version } = await fetchLatestBaileysVersion()); } catch {}
  const s = makeWASocket({ version, auth: state, logger: pino({ level: "silent" }), printQRInTerminal: false, browser: ["Ubuntu", "Chrome", "22.04.4"], markOnlineOnConnect: false, syncFullHistory: false });
  sock = s;
  let pediu = false;
  s.ev.on("creds.update", saveCreds);

  s.ev.on("connection.update", async u => {
    if (sock !== s) return;
    const { connection, lastDisconnect, qr } = u;
    if (qr && !state.creds.registered && !pediu) {
      pediu = true;
      try {
        const c = await s.requestPairingCode(NUMERO_BOT);
        codigo = c.match(/.{1,4}/g).join("-"); codigoEm = Date.now(); estado = "escreve o código no WhatsApp";
        console.log("CÓDIGO DE LIGAÇÃO:", codigo);
      } catch (e) { console.error("Erro ao pedir código:", e.message); pediu = false; }
    }
    if (connection === "connecting") estado = "a ligar";
    if (connection === "open") { estado = "ligado ✅"; codigo = ""; console.log("✅ WHATSAPP LIGADO. Bot online."); }
    if (connection === "close") {
      const c = lastDisconnect?.error?.output?.statusCode;
      estado = "desligado (" + c + ")"; console.log("Ligação encerrada:", c); sock = null;
      if (c === DisconnectReason.loggedOut) { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); return reiniciar(3000); }
      if (c === DisconnectReason.connectionReplaced) return console.log("Outra instância usa este número. Parado.");
      reiniciar(c === DisconnectReason.restartRequired ? 1000 : 8000);
    }
  });

  s.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify" || sock !== s) return;
    for (const m of messages) { try { await processar(m); } catch (e) { console.error("Erro na mensagem:", e.message); } }
  });
}

iniciar().catch(e => { console.error("Erro ao iniciar:", e.message); reiniciar(10000); });
                                                                                                                                                                                                                                                      
