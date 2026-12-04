
const http = require("http");
const fs = require("fs");
const path = require("path");
const pino = require("pino");

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require("@whiskeysockets/baileys");

// ============================================
// STARLINK COMERCIAL - CONFIGURAÇÕES
// ============================================

const NUMERO_BOT = (process.env.NUMERO_BOT || "258871199047").replace(/\D/g, "");

const ADMIN_NUMEROS = (
  process.env.ADMIN_NUMEROS || NUMERO_BOT
).split(",").map(n => n.replace(/\D/g, "").trim()).filter(Boolean);

const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

const PORT = process.env.PORT || 3000;

const NOME_EMPRESA = "STARLINK COMERCIAL";
const ASSINATURA = "Blessed Comercial";

const PREÇOS = [
  { valor: 10, mb: 370 },
  { valor: 15, mb: 570 },
  { valor: 20, mb: 750 },
  { valor: 25, mb: 1024 },
  { valor: 30, mb: 1150 },
  { valor: 35, mb: 1300 },
  { valor: 40, mb: 1600 },
  { valor: 45, mb: 1800 },
  { valor: 50, mb: 2048 },
  { valor: 55, mb: 2150 },
  { valor: 60, mb: 2350 },
  { valor: 65, mb: 2580 },
  { valor: 70, mb: 2780 }
];

const logger = pino({ level: "silent" });

let sockAtual = null;
let codigoAtual = "";
let ultimaGeracaoCodigo = 0;
let reconectando = false;

// ============================================
// SERVIDOR DE ESTADO
// ============================================

http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });

  if (req.url === "/codigo") {
    return res.end(`
      <h2>STARLINK COMERCIAL</h2>
      <p>Estado: ${sockAtual ? "Bot iniciado" : "A iniciar"}</p>
      <h3>Código de associação:</h3>
      <h1>${codigoAtual || "A aguardar código..."}</h1>
      <p>Introduz este código no WhatsApp Business em
      Dispositivos associados → Associar dispositivo →
      Associar com número de telefone.</p>
    `);
  }

  res.end("STARLINK COMERCIAL - Bot ativo");
}).listen(PORT, "0.0.0.0", () => {
  console.log("Servidor ativo na porta " + PORT);
});

// ============================================
// FUNÇÕES GERAIS
// ============================================

function normalizarNumero(numero) {
  return String(numero || "").replace(/\D/g, "");
}

function formatarData(data = new Date()) {
  return new Intl.DateTimeFormat("pt-MZ", {
    timeZone: "Africa/Maputo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(data);
}

function dataHoje() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Maputo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function extrairTexto(msg) {
  if (!msg) return "";

  let conteudo = msg.message;

  if (!conteudo) return "";

  conteudo =
    conteudo.ephemeralMessage?.message ||
    conteudo.viewOnceMessage?.message ||
    conteudo.viewOnceMessageV2?.message ||
    conteudo.documentWithCaptionMessage?.message ||
    conteudo;

  return (
    conteudo.conversation ||
    conteudo.extendedTextMessage?.text ||
    conteudo.imageMessage?.caption ||
    conteudo.videoMessage?.caption ||
    conteudo.documentMessage?.caption ||
    ""
  ).trim();
}

function numeroDoRemetente(msg) {
  const key = msg.key || {};

  const alternativo = msg.key?.participantAlt;
  const participante = key.participant;

  const origem = alternativo || participante || key.remoteJid || "";

  return normalizarNumero(origem.split("@")[0].split(":")[0]);
}

function ehAdmin(numero) {
  const n = normalizarNumero(numero);
  return ADMIN_NUMEROS.some(a => a === n);
}

function obterGrupo(msg) {
  return String(msg.key?.remoteJid || "").endsWith("@g.us");
}

function formatarVolume(mb) {
  if (mb >= 1024) {
    const gb = mb / 1024;
    return Number.isInteger(gb) ? `${gb}GB` : `${gb.toFixed(2)}GB`;
  }
  return `${mb}MB`;
}

function encontrarPacote(texto) {
  const t = String(texto || "").toUpperCase().replace(/\s/g, "");

  const match = t.match(/(\d+(?:[.,]\d+)?)\s*(GB|MB)/);

  if (!match) return null;

  const quantidade = Number(match[1].replace(",", "."));
  const unidade = match[2];

  const mb = Math.round(unidade === "GB" ? quantidade * 1024 : quantidade);

  if (!mb || mb <= 0) return null;

  return mb;
}

// ============================================
// SUPABASE
// ============================================

async function supabase(tabela, metodo = "GET", dados = null, filtro = "") {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error("Configuração Supabase incompleta.");
  }

  const opcoes = {
    method: metodo,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    }
  };

  if (dados) {
    opcoes.body = JSON.stringify(dados);
  }

  const resposta = await fetch(
    `${SUPABASE_URL}/rest/v1/${tabela}${filtro ? "?" + filtro : ""}`,
    opcoes
  );

  const texto = await resposta.text();

  if (!resposta.ok) {
    throw new Error(`Supabase ${resposta.status}: ${texto}`);
  }

  return texto ? JSON.parse(texto) : [];
}

// ============================================
// RESPOSTAS PÚBLICAS
// ============================================

function textoTabela() {
  let linhas = PREÇOS.map(p => {
    return `┃ 💰 ${String(p.valor).padStart(2, " ")} MT  ➜  ${formatarVolume(p.mb)}`;
  }).join("\n");

  return `╭━━━ Internet ━━━╮
┃
┃ 𝐒𝐓𝐀𝐑𝐋𝐈𝐍𝐊 𝐂𝐎𝐌𝐄𝐑𝐂𝐈𝐀𝐋
┃
┃ ━━━ DIÁRIO • 24H ━━━
┃
${linhas}
┃
┃ ⚡ ATIVA NA HORA
┃ 📞 871199047
┃
╰━━━━━━━━━━━━━━╯`;
}

function textoPagamento() {
  return `╭━━━ PAGAMENTO ━━━╮
┃
┃ 💳 FORMAS DE PAGAMENTO
┃
┃ 📱 M-PESA
┃ Número: 841281459
┃ Titular: LINDA
┃
┃ 📱 E-MOLA
┃ Número: 871199047
┃ Titular: FRANCISCO
┃
┃
┃ 📩 Depois de pagar, envia
┃ o comprovativo aqui no grupo.
┃
╰━━━━━━━━━━━━━━━━╯
⭐ STARLINK COMERCIAL`;
}

// ============================================
// LEITURA DOS COMPROVATIVOS
// ============================================

function analisarComprovativo(texto) {
  const t = String(texto || "").replace(/\r/g, "");

  // M-Pesa
  const mpesa = t.match(
    /Confirmado\s+([A-Z0-9]+)\.\s*Transferiste\s+([\d,.]+)\s*MT[\s\S]*?para\s+(\d{9,15})\s*-\s*([^\n]+?)(?:\s+aos|\s+às|$)/i
  );

  if (mpesa) {
    return {
      referencia: mpesa[1].trim(),
      metodo: "M-Pesa",
      valor: Number(mpesa[2].replace(",", ".")),
      numero_destinatario: mpesa[3].trim(),
      nome_destinatario: mpesa[4].trim()
    };
  }

  // E-Mola
  const emola = t.match(
    /ID\s+da\s+transa[cç][aã]o\s+([A-Z0-9.]+)\.\s*Transferiste\s+([\d,.]+)\s*MT[\s\S]*?para\s+conta\s+(\d{9,15})\s*,\s*nome:\s*([^\n]+?)(?:\s+as|\s+às|$)/i
  );

  if (emola) {
    return {
      referencia: emola[1].trim(),
      metodo: "E-Mola",
      valor: Number(emola[2].replace(",", ".")),
      numero_destinatario: emola[3].trim(),
      nome_destinatario: emola[4].trim()
    };
  }

  return null;
}

// ============================================
// REGISTAR COMPROVATIVO
// ============================================

async function registarComprovativo(msg, texto, jid) {
  const dados = analisarComprovativo(texto);

  if (!dados) return false;

  const cliente = numeroDoRemetente(msg);

  if (!cliente) return false;

  const existente = await supabase(
    "pagamentos",
    "GET",
    null,
    `referencia=eq.${encodeURIComponent(dados.referencia)}&select=id,estado`
  );

  if (existente.length) {
    await sockAtual.sendMessage(jid, {
      text: "⚠️ Este comprovativo já foi enviado anteriormente."
    });
    return true;
  }

  await supabase("pagamentos", "POST", {
    referencia: dados.referencia,
    metodo: dados.metodo,
    valor: dados.valor,
    nome_destinatario: dados.nome_destinatario,
    numero_destinatario: dados.numero_destinatario,
    numero_cliente: cliente,
    estado: "pendente",
    comprovativo_original: texto
  });

  const aviso = `╭━━━ NOVO PAGAMENTO ━━━╮

✅ COMPROVATIVO DETECTADO

🔑 Referência: ${dados.referencia}
💳 Método: ${dados.metodo}
💰 Valor: ${dados.valor.toFixed(2)} MT
👤 Destinatário: ${dados.nome_destinatario}
☎️ Número destino: ${dados.numero_destinatario}
📱 Cliente: ${cliente}
⏰ Recebido: ${formatarData()}

⏳ Estado: AGUARDA APROVAÇÃO

Para aprovar, responde a esta mensagem com:
.comprar 1GB

╰━━━━━━━━━━━━━━━━━━━━╯`;

  await sockAtual.sendMessage(jid, { text: aviso });

  for (const admin of ADMIN_NUMEROS) {
    if (admin === NUMERO_BOT) continue;

    try {
      await sockAtual.sendMessage(`${admin}@s.whatsapp.net`, {
        text: aviso
      });
    } catch (e) {
      console.log("Não foi possível notificar admin:", admin);
    }
  }

  return true;
}

// ============================================
// APROVAR COMPRA
// ============================================

function textoCitado(msg) {
  const contexto =
    msg.message?.extendedTextMessage?.contextInfo ||
    msg.message?.imageMessage?.contextInfo ||
    {};

  const citado = contexto.quotedMessage;

  if (!citado) return "";

  return (
    citado.conversation ||
    citado.extendedTextMessage?.text ||
    citado.imageMessage?.caption ||
    ""
  );
}

async function aprovarCompra(msg, jid, comando) {
  const citado = textoCitado(msg);

  const ref = citado.match(/(?:Referência|Refer[eê]ncia|🔑)\s*:?\s*([A-Z0-9.]+)/i);

  if (!ref) {
    await sockAtual.sendMessage(jid, {
      text: "⚠️ Responde diretamente à mensagem do comprovativo ou da notificação administrativa."
    });
    return;
  }

  const referencia = ref[1];

  const mb = encontrarPacote(comando);

  if (!mb) {
    await sockAtual.sendMessage(jid, {
      text: "⚠️ Indica o pacote. Exemplo: .comprar 1GB"
    });
    return;
  }

  const pagamentos = await supabase(
    "pagamentos",
    "GET",
    null,
    `referencia=eq.${encodeURIComponent(referencia)}&select=*`
  );

  if (!pagamentos.length) {
    await sockAtual.sendMessage(jid, {
      text: "❌ Comprovativo não encontrado."
    });
    return;
  }

  const pagamento = pagamentos[0];

  if (pagamento.estado !== "pendente") {
    await sockAtual.sendMessage(jid, {
      text: "⚠️ Este comprovativo já foi processado. Estado: " + pagamento.estado
    });
    return;
  }

  const pacote = PREÇOS.find(p => p.mb === mb);

  if (pacote && Number(pagamento.valor) < pacote.valor) {
    await sockAtual.sendMessage(jid, {
      text: `⚠️ Atenção: o pacote custa ${pacote.valor} MT, mas o comprovativo indica ${pagamento.valor} MT. Verifica antes de aprovar.`
    });
    return;
  }

  await supabase(
    "pagamentos",
    "PATCH",
    { estado: "processando" },
    `referencia=eq.${encodeURIComponent(referencia)}&estado=eq.pendente`
  );

  try {
    const numero = pagamento.numero_cliente;

    const clientes = await supabase(
      "clientes",
      "GET",
      null,
      `whatsapp=eq.${encodeURIComponent(numero)}&select=*`
    );

    let cliente;
    const nomeWhatsApp = msg.pushName || "Cliente";

    if (clientes.length) {
      cliente = clientes[0];

      const atualizado = await supabase(
        "clientes",
        "PATCH",
        {
          nome: cliente.nome || nomeWhatsApp,
          numero_receber: pagamento.numero_destinatario,
          total_compras: Number(cliente.total_compras || 0) + 1,
          total_mb: Number(cliente.total_mb || 0) + mb,
          total_gasto: Number(cliente.total_gasto || 0) + Number(pagamento.valor),
          ultima_compra: new Date().toISOString()
        },
        `id=eq.${cliente.id}&select=*`
      );

      cliente = atualizado[0] || cliente;
    } else {
      const criado = await supabase("clientes", "POST", {
        whatsapp: numero,
        nome: nomeWhatsApp,
        numero_receber: pagamento.numero_destinatario,
        total_compras: 1,
        total_mb: mb,
        total_gasto: Number(pagamento.valor),
        criado_em: new Date().toISOString(),
        ultima_compra: new Date().toISOString()
      });

      cliente = criado[0];
    }

    if (!cliente) throw new Error("Não foi possível guardar o cliente.");

    const venda = await supabase("vendas", "POST", {
      cliente_id: cliente.id,
      pagamento_id: pagamento.id,
      valor_mt: Number(pagamento.valor),
      quantidade_mb: mb,
      destino: pagamento.numero_destinatario,
      estado: "aprovada"
    });

    const vendasHoje = await supabase(
      "vendas",
      "GET",
      null,
      `cliente_id=eq.${cliente.id}&estado=eq.aprovada&select=id,criado_em`
    );

    const hoje = dataHoje();

    const comprasHoje = vendasHoje.filter(v => {
      return String(v.criado_em || "").slice(0, 10) === hoje;
    }).length;

    const todosClientes = await supabase(
      "clientes",
      "GET",
      null,
      "select=id,nome,total_mb&order=total_mb.desc&limit=1"
    );

    const maior = todosClientes[0];

    const totalMB = Number(cliente.total_mb || mb);
    const totalGasto = Number(cliente.total_gasto || pagamento.valor);

    await supabase(
      "pagamentos",
      "PATCH",
      {
        estado: "aprovado",
        aprovado_em: new Date().toISOString(),
        aprovado_por: numeroDoRemetente(msg)
      },
      `referencia=eq.${encodeURIComponent(referencia)}`
    );

    const resposta = `╭┉━─━┈─━┈━─━─━━┉⟐
┃ ✨ ʙʟᴇssᴇᴅ ᴄᴏᴍᴇʀᴄɪᴀʟ
┃ ✅ ᴄᴏᴍᴘʀᴀ ᴄᴏɴғɪʀᴍᴀᴅᴀ
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 👤 ɴᴏᴍᴇ: ${cliente.nome || nomeWhatsApp}
┃ 🔢 ᴄᴏᴍᴘʀᴀᴅᴏʀ ɴº: ${cliente.id}
┃ 🛒 ᴄᴏᴍᴘʀᴀ ᴅᴏ ᴅɪᴀ: ${comprasHoje}ª compra
┃ 💰 ᴛᴏᴛᴀʟ ᴅᴇ ᴄᴏᴍᴘʀᴀ: ${formatarVolume(totalMB)}
┃ 🏆 ᴍᴀɪᴏʀ ᴄᴏᴍᴘʀᴀᴅᴏʀ: ${maior ? formatarVolume(Number(maior.total_mb || 0)) : "—"}
┃ 💵 ᴄᴏʙʀᴀᴅᴏ: ${Number(pagamento.valor).toFixed(2)}MT
┃ 💸 ᴛᴏᴛᴀʟ ǫᴜᴇ ɢᴀsᴛᴏᴜ: ${totalGasto.toFixed(2)}MT
╰┉━─━┈─━┈━─━─━━┉⟐

╭┉━─━┈─━┈━─━─━━┉⟐
┃ 🌟 ᴏʙʀɪɢᴀᴅᴏ ᴘᴇʟᴀ ᴄᴏɴғɪᴀɴᴄ̧ᴀ!
┃ ✍️ ᴀssɪɴᴀᴅᴏ ᴘᴏʀ: Blessed
┃ 👨‍💼 ᴅʀ ᴅᴀ ᴇᴍᴘʀᴇsᴀ: Blessed Comercial
╰┉━─━┈─━┈━─━─━━┉⟐`;

    await sockAtual.sendMessage(jid, { text: resposta });

    console.log("Compra aprovada:", referencia, "Cliente:", numero);

  } catch (erro) {
    console.error("Erro ao aprovar compra:", erro);

    await supabase(
      "pagamentos",
      "PATCH",
      { estado: "pendente" },
      `referencia=eq.${encodeURIComponent(referencia)}&estado=eq.processando`
    );

    await sockAtual.sendMessage(jid, {
      text: "❌ Não foi possível concluir o registo da compra. Verifica os logs e o Supabase antes de tentar novamente."
    });
  }
}

// ============================================
// COMANDOS ADMINISTRATIVOS
// ============================================

async function comandoAdmin(msg, jid, texto) {
  const numero = numeroDoRemetente(msg);

  if (!ehAdmin(numero)) return false;

  const comando = texto.trim();
  const lower = comando.toLowerCase();

  if (lower.startsWith(".comprar ") || lower.startsWith(".compra ")) {
    await aprovarCompra(msg, jid, comando);
    return true;
  }

  if (lower === ".grupo f" || lower === ".grupo a") {
    if (!obterGrupo(msg)) return true;

    const metadata = await sockAtual.groupMetadata(jid);

    const botJid = sockAtual.user?.id?.split(":")[0] || "";
    const botNumero = normalizarNumero(botJid.split("@")[0]);

    const botParticipante = metadata.participants.find(p => {
      return normalizarNumero((p.id || "").split("@")[0]) === botNumero;
    });

    if (!botParticipante?.admin) {
      await sockAtual.sendMessage(jid, {
        text: "⚠️ O bot precisa ser administrador do grupo."
      });
      return true;
    }

    await sockAtual.groupSettingUpdate(
      jid,
      lower === ".grupo f" ? "announcement" : "not_announcement"
    );

    await sockAtual.sendMessage(jid, {
      text: lower === ".grupo f"
        ? "🔒 Grupo fechado. Apenas administradores podem enviar mensagens."
        : "🔓 Grupo aberto. Todos podem enviar mensagens."
    });

    return true;
  }

  if (lower === ".ban") {
    const contexto = msg.message?.extendedTextMessage?.contextInfo;
    const alvo = contexto?.participant;

    if (!obterGrupo(msg) || !alvo) {
      await sockAtual.sendMessage(jid, {
        text: "⚠️ Responde à mensagem do membro que desejas banir com .ban"
      });
      return true;
    }

    const metadata = await sockAtual.groupMetadata(jid);
    const botNumero = normalizarNumero((sockAtual.user?.id || "").split("@")[0]);

    const botParticipante = metadata.participants.find(p =>
      normalizarNumero((p.id || "").split("@")[0]) === botNumero
    );

    if (!botParticipante?.admin) {
      await sockAtual.sendMessage(jid, {
        text: "⚠️ O bot precisa ser administrador para banir membros."
      });
      return true;
    }

    await sockAtual.groupParticipantsUpdate(jid, [alvo], "remove");
    await sockAtual.sendMessage(jid, { text: "✅ Membro removido do grupo." });

    return true;
  }

  if (lower === ".clientes") {
    const clientes = await supabase(
      "clientes",
      "GET",
      null,
      "select=id,nome,whatsapp,total_compras,total_mb,total_gasto&order=total_compras.desc&limit=50"
    );

    const linhas = clientes.map(c =>
      `👤 ${c.nome || "Cliente"}\n📱 ${c.whatsapp}\n🛒 ${c.total_compras} compras\n📦 ${formatarVolume(Number(c.total_mb || 0))}\n`
    );

    await sockAtual.sendMessage(jid, {
      text: `📋 CLIENTES REGISTADOS\n\n${linhas.join("\n") || "Sem clientes registados."}`
    });

    return true;
  }

  if (lower === ".vip") {
    const clientes = await supabase(
      "clientes",
      "GET",
      null,
      "select=nome,whatsapp,total_mb&total_mb=gte.5120&order=total_mb.desc"
    );

    const linhas = clientes.map(c =>
      `🏆 ${c.nome || "Cliente"} — ${formatarVolume(Number(c.total_mb || 0))}`
    );

    await sockAtual.sendMessage(jid, {
      text: `⭐ CLIENTES VIP (5GB OU MAIS)\n\n${linhas.join("\n") || "Ainda não existem clientes VIP."}`
    });

    return true;
  }

  if (lower === ".relatorio") {
    const vendas = await supabase(
      "vendas",
      "GET",
      null,
      "select=valor_mt,quantidade_mb,criado_em&estado=eq.aprovada"
    );

    const hoje = dataHoje();

    const doDia = vendas.filter(v =>
      String(v.criado_em || "").slice(0, 10) === hoje
    );

    const totalMT = doDia.reduce((s, v) => s + Number(v.valor_mt || 0), 0);
    const totalMB = doDia.reduce((s, v) => s + Number(v.quantidade_mb || 0), 0);

    await sockAtual.sendMessage(jid, {
      text: `📊 RELATÓRIO DIÁRIO\n\n📅 ${hoje}\n🛒 Vendas: ${doDia.length}\n💰 Total: ${totalMT.toFixed(2)} MT\n📦 Internet vendida: ${formatarVolume(totalMB)}`
    });

    return true;
  }

  return false;
}

// ============================================
// PROCESSAR MENSAGENS
// ============================================

async function processarMensagem(msg) {
  if (!msg.message || msg.key.fromMe) return;

  const jid = msg.key.remoteJid;
  if (!jid) return;

  const texto = extrairTexto(msg);
  if (!texto) return;

  const comando = texto.trim().toLowerCase();

  try {
    // Clientes só têm acesso a estes dois comandos
    if (comando === "tabela") {
      await sockAtual.sendMessage(jid, {
        text: textoTabela()
      }, { quoted: msg });
      return;
    }

    if (comando === "pagamento") {
      await sockAtual.sendMessage(jid, {
        text: textoPagamento()
      }, { quoted: msg });
      return;
    }

    // Comandos administrativos
    if (await comandoAdmin(msg, jid, texto)) return;

    // Comprovativos
    const processado = await registarComprovativo(msg, texto, jid);

    if (processado) return;

  } catch (erro) {
    console.error("Erro ao processar mensagem:", erro);

    try {
      await sockAtual.sendMessage(jid, {
        text: "⚠️ Ocorreu um erro ao processar a mensagem. Contacta o administrador."
      });
    } catch (_) {}
  }
}

// ============================================
// LIGAÇÃO WHATSAPP
// ============================================

async function
