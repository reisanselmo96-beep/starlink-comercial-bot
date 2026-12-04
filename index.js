const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
const pino = require("pino");
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require("@whiskeysockets/baileys");

// ===== 1. CONFIGURAÇÃO =====
function limparNumero(n) { return String(n || "").replace(/@s\.whatsapp\.net|@lid/g, "").replace(/\D/g, ""); }
const NUMERO_BOT = limparNumero(process.env.NUMERO_BOT || "258871199047");
const ADMIN_NUMEROS = (process.env.ADMIN_NUMEROS || NUMERO_BOT).split(",").map(limparNumero).filter(Boolean);
const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";
const PORT = Number(process.env.PORT || 3000);
const SETUP_KEY = process.env.SETUP_KEY || "";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const VIP_MB = 5120;

let sock = null, estado = "a iniciar", codigo = "", codigoEm = 0, agendado = false;
const emProcessamento = new Set();

// ===== 2. TEXTOS =====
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
┃ 👤 ᴛɪᴛᴜʟᴀʀ: Linda
┃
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

// ===== 3. SERVIDOR / CÓDIGO =====
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  if (u.pathname === "/codigo" && SETUP_KEY && u.searchParams.get("k") === SETUP_KEY) {
    const ativo = codigo && Date.now() - codigoEm < 180000;
    return res.end(`<meta http-equiv="refresh" content="4"><meta name="viewport" content="width=device-width"><body style="font:22px system-ui;text-align:center;padding:24px"><p>Número: <b>${NUMERO_BOT}</b></p><p>Estado: <b>${estado}</b></p><p>${ativo ? "Código:<br><b style='font-size:46px'>" + codigo + "</b>" : "Sem código ativo."}</p>`);
  }
  res.end("STARLINK COMERCIAL - BOT ONLINE");
}).listen(PORT, "0.0.0.0", () => console.log("Servidor ativo na porta " + PORT));

// ===== 4. FUNÇÕES GERAIS =====
const jidNumero = j => (j ? limparNumero(String(j).split("@")[0].split(":")[0]) : "");
const isGrupo = j => Boolean(j && j.endsWith("@g.us"));
const isAdmin = n => ADMIN_NUMEROS.includes(limparNumero(n));
const formatarMT = v => `${Number(v || 0).toFixed(2)}MT`;
const formatarGB = mb => `${Number((Number(mb || 0) / 1024).toFixed(1))}GB`;
const dataMaputo = () => new Date().toLocaleString("pt-PT", { timeZone: "Africa/Maputo" });

function extrairTexto(msg) {
  let m = msg.message || {};
  m = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m;
  return (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || "").trim();
}
function contextoDe(msg) {
  const m = msg.message || {};
  return m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || m.videoMessage?.contextInfo || m.documentMessage?.contextInfo || null;
}
const textoCitado = q => q ? (q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || q.videoMessage?.caption || q.documentMessage?.caption || "").trim() : "";

function converterQuantidade(v) {
  const m = String(v || "").toLowerCase().replace(",", ".").trim().match(/^(\d+(?:\.\d+)?)\s*(gb|g|mb|m)$/);
  if (!m) return 0;
  const q = Number(m[1]);
  if (!Number.isFinite(q) || q <= 0) return 0;
  return Math.round(m[2] === "gb" || m[2] === "g" ? q * 1024 : q);
}

// ===== 5. COMPROVATIVOS (M-Pesa DL / e-Mola PP) =====
function referenciaComprovativo(texto, numero, idMsg = "") {
  const t = String(texto || "");
  const r = t.match(/Confirmado\s+([A-Z0-9.]{5,}?)\./i) || t.match(/\b((?:DL|PP)[0-9A-Z.]{5,})\b/i) || t.match(/\b(AUTO-[0-9A-F]{10,})\b/i) ||
    t.match(/(?:refer[eê]ncia|ref|transa[cç][aã]o)\s*[:#-]?\s*([A-Z0-9.-]{5,})/i);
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
  const t = String(texto || "");
  if (/mpesa|m-pesa|\bDL[0-9A-Z]{5,}/i.test(t)) return "M-Pesa";
  if (/e-mola|emola|\bPP[0-9A-Z]{5,}/i.test(t)) return "e-Mola";
  return "Não identificado";
}
function identificarDestinatario(texto) {
  const t = String(texto || "");
  let d = t.match(/para\s+(\d{9,15})\s*-\s*(.+?)\s+a(?:o|os|s)\s/i)
    || t.match(/para\s+conta\s+(\d{9,15})\s*,?\s*nome\s*:\s*(.+?)\s+(?:as|às)\s/i)
    || t.match(/para\s+(\d{9,15})\s*,?\s*nome\s*:\s*(.+?)(?:\.|$)/i);
  return d ? { numero: d[1], nome: d[2].trim() } : { nome: "Não identificado", numero: "" };
}
const dataDoTexto = t => (String(t).match(/\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}.{0,12}?\d{1,2}:\d{2}(?::\d{2})?/) || [])[0] || "";

// ===== 6. SUPABASE =====
async function supabase(tabela, op = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error("Supabase não está configurado.");
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabela}${op.query || ""}`, {
    method: op.method || "GET",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: op.prefer || "return=representation" },
    body: op.body ? JSON.stringify(op.body) : undefined
  });
  const t = await r.text();
  let d = []; try { d = t ? JSON.parse(t) : []; } catch { d = t; }
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${JSON.stringify(d)}`);
  return d;
}
const procurarPagamento = async ref => (await supabase("pagamentos", { query: `?referencia=eq.${encodeURIComponent(ref)}&select=*&limit=1` }))[0] || null;
const procurarCliente = async n => (await supabase("clientes", { query: `?whatsapp=eq.${encodeURIComponent(n)}&select=*&limit=1` }))[0] || null;

// ===== 7. RECEBER COMPROVATIVO =====
async function receberComprovativo(msg, jid, numeroCliente, texto) {
  const anexo = Boolean(msg.message.imageMessage || msg.message.documentMessage);
  const referencia = referenciaComprovativo(texto, numeroCliente, msg.key.id);
  const existente = await procurarPagamento(referencia);
  if (existente) return void (await sock.sendMessage(jid, { text: existente.estado === "aprovado" ? "⚠️ Este comprovativo já foi aprovado." : "⚠️ Este comprovativo já foi recebido e está pendente de verificação." }));

  const valor = extrairValor(texto), metodo = identificarMetodo(texto), dest = identificarDestinatario(texto);
  if (!anexo && (!valor || metodo === "Não identificado")) {
    return void (await sock.sendMessage(jid, { text: "⚠️ Não consegui identificar todos os dados do comprovativo.\nEnvia o texto completo da confirmação de pagamento." }));
  }
  const nums = [...new Set(texto.match(/\b8[2-7]\d{7}\b/g) || [])];
  const receber = nums.find(n => n !== dest.numero) || numeroCliente;

  try {
    await supabase("pagamentos", { method: "POST", body: { referencia, metodo, valor, nome_destinatario: dest.nome, numero_destinatario: dest.numero, numero_cliente: numeroCliente, estado: "pendente", comprovativo_original: texto || "Comprovativo enviado como imagem ou documento." } });
  } catch (e) {
    if (/duplicate|unique|23505/i.test(e.message)) return void (await sock.sendMessage(jid, { text: "⚠️ Este comprovativo já foi recebido." }));
    throw e;
  }

  await sock.sendMessage(jid, { text: `✅ Comprovante detectado com sucesso 🇲🇿\n\n🔑 Chave: ${referencia}\n🗂️ Valor: ${valor ? valor.toFixed(2) + " MT" : "a confirmar"}\n🔖 Nome do destinatário: ${dest.nome}\n☎️ Destinatário: ${dest.numero || "—"}\n⏰ Recebido em: ${dataDoTexto(texto) || dataMaputo()}\n🧿 Número a receber: ${receber}\n\n🙏🏽 Obrigado por enviar o comprovativo.` });

  // Aviso só aos administradores (conversa privada), nunca ao cliente
  const aviso = `🔔 *NOVO COMPROVATIVO PENDENTE*\n\n👤 Cliente: ${numeroCliente}\n💳 Método: ${metodo}\n💰 Valor: ${valor ? valor.toFixed(2) + " MT" : "a confirmar (ver imagem)"}\n🧿 Número a receber: ${receber}\n🔑 Referência: ${referencia}\n\n⚠️ Confirma o recebimento real antes de aprovar.\nResponde a esta mensagem com:\n.comprar 1GB\nou escreve: .comprar 1GB ${referencia}`;
  for (const a of ADMIN_NUMEROS) await sock.sendMessage(`${a}@s.whatsapp.net`, { text: aviso }).catch(() => {});
  console.log("Comprovativo recebido:", referencia, metodo, valor, numeroCliente);
}

// ===== 8. APROVAR COMPRA =====
async function aprovarCompra(msg, jid, numeroAdmin, mb, refIndicada = "") {
  const say = t => sock.sendMessage(jid, { text: t });
  const ctx = contextoDe(msg) || {};
  const citado = textoCitado(ctx.quotedMessage);
  if (!refIndicada && !ctx.quotedMessage) return void (await say("❌ Responde à mensagem do comprovativo (ou da notificação) com .comprar 1GB\nou usa .comprar 1GB REFERENCIA"));

  let referencia = refIndicada.toUpperCase();
  if (!referencia && citado) referencia = referenciaComprovativo(citado, "", ctx.stanzaId || "");
  let pagamento = referencia ? await procurarPagamento(referencia) : null;

  if (!pagamento && !refIndicada) {
    const nc = (citado.match(/Cliente\s*:\s*(\d{9,15})/i) || [])[1] || jidNumero(ctx.participant || "");
    if (nc) pagamento = (await supabase("pagamentos", { query: `?numero_cliente=eq.${encodeURIComponent(nc)}&estado=eq.pendente&select=*&order=id.desc&limit=1` }))[0] || null;
  }
  if (!pagamento) return void (await say("❌ Não encontrei um comprovativo pendente para aprovar."));
  if (pagamento.estado === "aprovado") return void (await say("⚠️ Este comprovativo já foi aprovado."));
  if (pagamento.estado !== "pendente") return void (await say("⚠️ Este pagamento não está pendente (estado: " + pagamento.estado + ")."));
  if (emProcessamento.has(pagamento.id)) return void (await say("⏳ Esta compra já está a ser processada."));
  emProcessamento.add(pagamento.id);

  let reservado = false;
  try {
    if ((await supabase("vendas", { query: `?pagamento_id=eq.${pagamento.id}&select=id&limit=1` })).length) return void (await say("⚠️ Este pagamento já tem uma venda registada."));
    // Reserva atómica: só passa se ainda estiver pendente
    const r = await supabase("pagamentos", { method: "PATCH", query: `?id=eq.${pagamento.id}&estado=eq.pendente`, body: { estado: "aprovado", aprovado_em: new Date().toISOString(), aprovado_por: numeroAdmin } });
    if (!r.length) return void (await say("⚠️ Este comprovativo já foi tratado."));
    reservado = true;

    const num = pagamento.numero_cliente, agora = new Date().toISOString(), valor = Number(pagamento.valor || 0);
    const ant = await procurarCliente(num);
    let c;
    if (ant) {
      const novo = { total_compras: Number(ant.total_compras || 0) + 1, total_mb: Number(ant.total_mb || 0) + mb, total_gasto: Number(ant.total_gasto || 0) + valor, ultima_compra: agora };
      c = (await supabase("clientes", { method: "PATCH", query: `?id=eq.${ant.id}`, body: novo }))[0] || { ...ant, ...novo };
    } else {
      c = (await supabase("clientes", { method: "POST", body: { whatsapp: num, nome: num, numero_receber: num, total_compras: 1, total_mb: mb, total_gasto: valor, ultima_compra: agora } }))[0];
    }
    if (!c?.id) throw new Error("Não foi possível guardar o cliente.");
    await supabase("vendas", { method: "POST", body: { cliente_id: c.id, pagamento_id: pagamento.id, valor_mt: valor, quantidade_mb: mb, destino: num, estado: "aprovado" } });
    reservado = false;                                                      // venda gravada: não reverter

    // Estatísticas (se falharem, a confirmação segue na mesma)
    const totalMB = Number(c.total_mb || 0), totalGasto = Number(c.total_gasto || 0);
    let hoje = 1, maiorMB = totalMB;
    try {
      const t = new Date(Date.now() + 2 * 3600e3);                          // Maputo = UTC+2
      const inicio = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) - 2 * 3600e3).toISOString();
      hoje = (await supabase("pagamentos", { query: `?numero_cliente=eq.${encodeURIComponent(num)}&estado=eq.aprovado&aprovado_em=gte.${encodeURIComponent(inicio)}&select=id` })).length || 1;
      maiorMB = Number((await supabase("clientes", { query: "?select=total_mb&order=total_mb.desc&limit=1" }))[0]?.total_mb || totalMB);
    } catch (e) { console.error("Estatísticas:", e.message); }

    const n = limparNumero(num);
    await sock.sendMessage(jid, { mentions: [`${n}@s.whatsapp.net`], text: `╭┉━─━┈─━┈━─━─━━┉⟐
┃ ✨ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
┃ ✅ ᴄᴏᴍᴘʀᴀ ᴄᴏɴғɪʀᴍᴀᴅᴀ
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 👤 ɴᴏᴍᴇ: @${n}
┃ 🔢 ᴄᴏᴍᴘʀᴀᴅᴏʀ ɴº: ${c.id}
┃ 🛒 ᴄᴏᴍᴘʀᴀ ᴅᴏ ᴅɪᴀ: ${hoje}ª compra
┃ 📦 ᴇɴᴛʀᴇɢᴜᴇ: ${mb}MB
┃ 💰 ᴛᴏᴛᴀʟ ᴅᴇ ᴄᴏᴍᴘʀᴀ: ${formatarGB(totalMB)}
┃ 🏆 ᴍᴀɪᴏʀ ᴄᴏᴍᴘʀᴀᴅᴏʀ: ${formatarGB(maiorMB)}
┃ 💵 ᴄᴏʙʀᴀᴅᴏ: ${formatarMT(valor)}
┃ 💸 ᴛᴏᴛᴀʟ ǫᴜᴇ ɢᴀsᴛᴏᴜ: ${formatarMT(totalGasto)}
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ ❤️ ᴏʙʀɪɢᴀᴅᴏ ᴘᴇʟᴀ ᴄᴏɴғɪᴀɴᴄ̧ᴀ!
┃ ✍️ ᴀssɪɴᴀᴅᴏ ᴘᴏʀ:
┃ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
╰┉━─━┈─━┈━─━─━━┉⟐` });
    if (jid !== `${n}@s.whatsapp.net`) await sock.sendMessage(`${n}@s.whatsapp.net`, { text: `✅ *PAGAMENTO CONFIRMADO!*\n\nCompra registada: ${mb} MB.\n\nObrigado por escolher a STARLINK COMERCIAL!` }).catch(() => {});
    console.log("Compra aprovada:", pagamento.referencia, num, mb, valor);
  } catch (e) {
    console.error("Erro ao aprovar compra:", e.message);
    if (reservado) await supabase("pagamentos", { method: "PATCH", query: `?id=eq.${pagamento.id}`, body: { estado: "pendente", aprovado_em: null, aprovado_por: null } }).catch(() => {});
    await say("❌ Não foi possível concluir o registo da compra. Verifica os logs do Render e o Supabase antes de tentar de novo.");
  } finally { emProcessamento.delete(pagamento.id); }
}

// ===== 9. COMANDOS ADMINISTRATIVOS =====
const adminDoGrupo = (meta, id) => { const p = (meta.participants || []).find(x => jidNumero(x.id) === jidNumero(id) || jidNumero(x.phoneNumber) === jidNumero(id)); return Boolean(p && p.admin); };

async function executarAdmin(msg, jid, numero, texto) {
  const partes = texto.trim().split(/\s+/), cmd = partes[0].toLowerCase();
  const say = t => sock.sendMessage(jid, { text: t });

  if (cmd === ".ban" || cmd === ".grupo") {
    if (!isGrupo(jid)) return void (await say("Este comando só funciona dentro de um grupo."));
    const acao = (partes[1] || "").toLowerCase();
    if (cmd === ".grupo" && acao !== "f" && acao !== "a") return void (await say("Usa .grupo f para fechar ou .grupo a para abrir."));
    try {
      const meta = await sock.groupMetadata(jid);
      if (!adminDoGrupo(meta, numero)) return;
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
    if (!mb) return void (await say("Usa, por exemplo: .comprar 1GB ou .comprar 400MB"));
    return void (await aprovarCompra(msg, jid, numero, mb, partes[2] || ""));
  }
  if (cmd === ".clientes") {
    const cs = await supabase("clientes", { query: "?select=*&order=total_gasto.desc&limit=50" });
    if (!cs.length) return void (await say("Ainda não existem clientes registados."));
    return void (await say("*📋 CLIENTES*\n\n" + cs.map((c, i) => `${i + 1}. ${c.whatsapp}\nCompras: ${c.total_compras}\nInternet: ${c.total_mb} MB\nGasto: ${formatarMT(c.total_gasto)}`).join("\n\n")));
  }
  if (cmd === ".vip") {
    const cs = await supabase("clientes", { query: `?total_mb=gte.${VIP_MB}&select=*&order=total_mb.desc` });
    if (!cs.length) return void (await say("Ainda não existem clientes VIP."));
    return void (await say("*⭐ CLIENTES VIP — 5 GB OU MAIS*\n\n" + cs.map((c, i) => `${i + 1}. ⭐ ${c.whatsapp} — ${c.total_mb} MB`).join("\n")));
  }
  if (cmd === ".relatorio") {
    const ps = await supabase("pagamentos", { query: "?estado=eq.aprovado&select=valor&limit=1000" });
    const vs = await supabase("vendas", { query: "?estado=eq.aprovado&select=quantidade_mb&limit=1000" });
    const cs = await supabase("clientes", { query: "?select=id&limit=1000" });
    return void (await say(`📊 *RELATÓRIO STARLINK COMERCIAL*\n\nClientes: ${cs.length}\nVendas aprovadas: ${vs.length}\nInternet vendida: ${vs.reduce((s, v) => s + Number(v.quantidade_mb || 0), 0)} MB\nTotal recebido: ${formatarMT(ps.reduce((s, p) => s + Number(p.valor || 0), 0))}`));
  }
}

// ===== 10. PROCESSAR MENSAGENS =====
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
    if (!isAdmin(numero)) return;                                           // ignora quem não é admin
    try { await executarAdmin(msg, jid, numero, texto); }
    catch (e) { console.error("Erro no comando:", e.message); await sock.sendMessage(jid, { text: "❌ Erro ao executar o comando. Vê os logs do Render." }); }
    return;
  }

  if (fromMe) return;
  const m = msg.message;
  const anexo = Boolean(m.imageMessage || m.documentMessage);
  if (pareceComprovativo(texto) || (anexo && !isGrupo(jid))) {
    try { await receberComprovativo(msg, jid, numero, texto); }
    catch (e) { console.error("Erro ao guardar comprovativo:", e.message); await sock.sendMessage(jid, { text: "❌ Não consegui registar o comprovativo. Tenta novamente mais tarde." }); }
  }
}
const pareceComprovativo = t => /confirmado|transferiste|mpesa|m-pesa|e-mola|emola|\b(?:DL|PP)[0-9A-Z.]{5,}\b/i.test(String(t || ""));

// ===== 11. LIGAÇÃO AO WHATSAPP =====
function reiniciar(ms) { if (agendado) return; agendado = true; setTimeout(() => { agendado = false; iniciar().ca
