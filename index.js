
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const pino = require("pino");

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");

// ==========================================
// CONFIGURAÇÕES
// ==========================================

const NUMERO_BOT = limparNumero(
  process.env.NUMERO_BOT || "258871199047"
);

const ADMIN_NUMEROS = (
  process.env.ADMIN_NUMEROS || NUMERO_BOT
)
  .split(",")
  .map(limparNumero)
  .filter(Boolean);

const AUTH_DIR = process.env.AUTH_DIR || "./auth_info";
const PORT = process.env.PORT || 3000;
const SETUP_KEY = process.env.SETUP_KEY || "";

const SUPABASE_URL = (
  process.env.SUPABASE_URL || ""
).replace(/\/$/, "");

const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || "";

let sock;
let codigoSolicitado = false;
let reconectando = false;

// ==========================================
// TABELA DE PREÇOS
// ==========================================

const PRECOS = {
  370: 10,
  570: 15,
  750: 20,
  1024: 25,
  1150: 30,
  1300: 35,
  1600: 40,
  1800: 45,
  2048: 50,
  2150: 55,
  2350: 60,
  2580: 65,
  2780: 70
};

const TABELA = `╭━━━ STARLINK COMERCIAL ━━━╮
┃       TABELA DE INTERNET
┣━━━━━━━━━━━━━━━━━━━━
┃ 370 MB  — 10 MT
┃ 570 MB  — 15 MT
┃ 750 MB  — 20 MT
┃ 1 GB    — 25 MT
┃ 1150 MB — 30 MT
┃ 1300 MB — 35 MT
┃ 1600 MB — 40 MT
┃ 1800 MB — 45 MT
┃ 2 GB    — 50 MT
┃ 2150 MB — 55 MT
┃ 2350 MB — 60 MT
┃ 2580 MB — 65 MT
┃ 2780 MB — 70 MT
╰━━━━━━━━━━━━━━━━━━━━╯

Para comprar, envia o comprovativo de pagamento.`;

// ==========================================
// FUNÇÕES GERAIS
// ==========================================

function limparNumero(numero) {
  return String(numero || "")
    .replace(/@s\.whatsapp\.net/g, "")
    .replace(/@lid/g, "")
    .replace(/\D/g, "");
}

function jidNumero(jid) {
  if (!jid) return "";
  return limparNumero(jid.split("@")[0].split(":")[0]);
}

function escapar(texto) {
  return String(texto || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function isGrupo(jid) {
  return jid && jid.endsWith("@g.us");
}

function isAdmin(numero) {
  const n = limparNumero(numero);
  return ADMIN_NUMEROS.includes(n);
}

function extrairTexto(msg) {
  const m = msg.message || {};

  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedButtonId ||
    m.listResponseMessage?.singleSelectReply?.selectedRowId ||
    ""
  ).trim();
}

function mensagemCitada(msg) {
  const m = msg.message || {};

  return (
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.documentMessage?.contextInfo ||
    null
  );
}

function converterQuantidade(valor) {
  const v = String(valor || "")
    .toLowerCase()
    .replace(",", ".")
    .trim();

  const match = v.match(/^(\d+(?:\.\d+)?)\s*(gb|g|mb|m)$/);

  if (!match) return 0;

  const quantidade = Number(match[1]);
  const unidade = match[2];

  if (!Number.isFinite(quantidade) || quantidade <= 0) {
    return 0;
  }

  return Math.round(
    unidade === "gb" || unidade === "g"
      ? quantidade * 1024
      : quantidade
  );
}

function formatarMT(valor) {
  return `${Number(valor || 0).toFixed(2)} MT`;
}

function referenciaComprovativo(texto, numero) {
  const t = String(texto || "");

  const candidatos = [
    /(?:refer[eê]ncia|ref(?:erence)?|transa[cç][aã]o|transaction|id)\s*[:#-]?\s*([A-Z0-9-]{5,})/i,
    /\b([A-Z]{2,5}\d{6,})\b/i
  ];

  for (const regex of candidatos) {
    const resultado = t.match(regex);
    if (resultado) return resultado[1].toUpperCase();
  }

  return "AUTO-" + crypto
    .createHash("sha256")
    .update(`${numero}|${t}`)
    .digest("hex")
    .slice(0, 24)
    .toUpperCase();
}

function extrairValor(texto) {
  const t = String(texto || "");

  const padroes = [
    /(?:valor|montante|amount)\s*[:=]?\s*(?:MZN|MT)?\s*([\d.,]+)/i,
    /(?:MZN|MT)\s*([\d.,]+)/i,
    /([\d.,]+)\s*(?:MZN|MT)\b/i
  ];

  for (const regex of padroes) {
    const resultado = t.match(regex);

    if (resultado) {
      const valor = Number(
        resultado[1].replace(/\s/g, "").replace(",", ".")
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

  if (t.includes("mpesa") || t.includes("m-pesa")) {
    return "M-Pesa";
  }

  if (t.includes("e-mola") || t.includes("emola")) {
    return "E-Mola";
  }

  return "Não identificado";
}

function identificarDestinatario(texto) {
  const metodo = identificarMetodo(texto);

  if (metodo === "M-Pesa") {
    return {
      nome: "Linda",
      numero: "841281459"
    };
  }

  if (metodo === "E-Mola") {
    return {
      nome: "Francisco",
      numero: "871199047"
    };
  }

  return {
    nome: "Não identificado",
    numero: ""
  };
}

// ==========================================
// SUPABASE
// ==========================================

async function supabase(tabela, opcoes = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error("Supabase não está configurado no Render.");
  }

  const url = `${SUPABASE_URL}/rest/v1/${tabela}${opcoes.query || ""}`;

  const resposta = await fetch(url, {
    method: opcoes.method || "GET",
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      Prefer: opcoes.prefer || "return=representation"
    },
    body: opcoes.body
      ? JSON.stringify(opcoes.body)
      : undefined
  });

  const texto = await resposta.text();

  let dados = [];

  try {
    dados = texto ? JSON.parse(texto) : [];
  } catch {
    dados = texto;
  }

  if (!resposta.ok) {
    throw new Error(
      `Supabase ${resposta.status}: ${JSON.stringify(dados)}`
    );
  }

  return dados;
}

async function procurarPagamento(referencia) {
  const query =
    `?referencia=eq.${encodeURIComponent(referencia)}` +
    "&select=*&limit=1";

  const dados = await supabase("pagamentos", { query });

  return dados[0] || null;
}

async function procurarCliente(numero) {
  const query =
    `?whatsapp=eq.${encodeURIComponent(numero)}` +
    "&select=*&limit=1";

  const dados = await supabase("clientes", { query });

  return dados[0] || null;
}

// ==========================================
// RECEBER COMPROVATIVOS
// ==========================================

async function receberComprovativo(msg, jid, numeroCliente, texto) {
  const referencia = referenciaComprovativo(
    texto,
    numeroCliente
  );

  const existente = await procurarPagamento(referencia);

  if (existente) {
    await sock.sendMessage(jid, {
      text: existente.estado === "aprovado"
        ? "Este comprovativo já foi aprovado."
        : "Este comprovativo já foi recebido e está pendente de verificação."
    });

    return;
  }

  const valor = extrairValor(texto);
  const metodo = identificarMetodo(texto);
  const destinatario = identificarDestinatario(texto);

  await supabase("pagamentos", {
    method: "POST",
    body: {
      referencia,
      metodo,
      valor,
      nome_destinatario: destinatario.nome,
      numero_destinatario: destinatario.numero,
      numero_cliente: numeroCliente,
      estado: "pendente",
      comprovativo_original: texto
    }
  });

  await sock.sendMessage(jid, {
    text:
      "✅ *COMPROVATIVO RECEBIDO!*\n\n" +
      "O teu pagamento foi enviado para verificação.\n" +
      "Aguarda a confirmação do administrador.\n\n" +
      `Referência: ${referencia}\n` +
      "Estado: PENDENTE"
  });

  const avisoAdmin =
    "🔔 *NOVO COMPROVATIVO RECEBIDO*\n\n" +
    `Cliente: ${numeroCliente}\n` +
    `Método: ${metodo}\n` +
    `Valor identificado: ${formatarMT(valor)}\n` +
    `Referência: ${referencia}\n\n` +
    "Responde ao comprovativo do cliente com:\n" +
    ".compra 2gb\n\n" +
    "Substitui 2gb pela quantidade correta.";

  for (const admin of ADMIN_NUMEROS) {
    const adminJid = `${admin}@s.whatsapp.net`;

    if (adminJid !== jid) {
      await sock.sendMessage(adminJid, {
        text: avisoAdmin
      }).catch(() => {});
    }
  }
}

// ==========================================
// APROVAR COMPRA
// ==========================================

async function aprovarCompra(msg, jid, numeroAdmin, quantidadeMB) {
  const contexto = mensagemCitada(msg);

  if (!contexto || !contexto.quotedMessage) {
    await sock.sendMessage(jid, {
      text: "❌ Responde diretamente à mensagem do comprovativo com .compra 2gb"
    });
    return;
  }

  const numeroCliente = jidNumero(
    contexto.participant || jid
  );

  const textoCitado =
    contexto.quotedMessage.conversation ||
    contexto.quotedMessage.extendedTextMessage?.text ||
    contexto.quotedMessage.imageMessage?.caption ||
    contexto.quotedMessage.videoMessage?.caption ||
    "";

  let referencia = referenciaComprovativo(
    textoCitado,
    numeroCliente
  );

  let pagamento = await procurarPagamento(referencia);

  // Se a referência automática não puder ser reconstruída,
  // procura o último pagamento pendente daquele cliente.
  if (!pagamento) {
    const query =
      `?numero_cliente=eq.${encodeURIComponent(numeroCliente)}` +
      "&estado=eq.pendente&select=*&order=criado_em.desc&limit=1";

    const pendentes = await supabase("pagamentos", { query });
    pagamento = pendentes[0] || null;
  }

  if (!pagamento) {
    await sock.sendMessage(jid, {
      text: "❌ Não encontrei um comprovativo pendente deste cliente."
    });
    return;
  }

  if (pagamento.estado === "aprovado") {
    await sock.sendMessage(jid, {
      text: "⚠️ Este pagamento já foi aprovado."
    });
    return;
  }

  const clienteNumero = pagamento.numero_cliente;
  const cliente = await procurarCliente(clienteNumero);

  const agora = new Date().toISOString();
  const valor = Number(pagamento.valor || 0);

  let clienteAtualizado;

  if (cliente) {
    const novoTotalCompras = Number(cliente.total_compras || 0) + 1;
    const novoTotalMB = Number(cliente.total_mb || 0) + quantidadeMB;
    const novoTotalGasto = Number(cliente.total_gasto || 0) + valor;

    const query = `?id=eq.${cliente.id}`;

    const resultado = await supabase("clientes", {
      method: "PATCH",
      query,
      body: {
        total_compras: novoTotalCompras,
        total_mb: novoTotalMB,
        total_gasto: novoTotalGasto,
        ultima_compra: agora
      }
    });

    clienteAtualizado = resultado[0] || {
      ...cliente,
      total_mb: novoTotalMB
    };
  } else {
    const resultado = await supabase("clientes", {
      method: "POST",
      body: {
        whatsapp: clienteNumero,
        nome: clienteNumero,
        numero_receber: clienteNumero,
        total_compras: 1,
        total_mb: quantidadeMB,
        total_gasto: valor,
        ultima_compra: agora
      }
    });

    clienteAtualizado = resultado[0];
  }

  // Registar a venda.
  await supabase("vendas", {
    method: "POST",
    body: {
      cliente_id: clienteAtualizado.id,
      pagamento_id: pagamento.id,
      valor_mt: valor,
      quantidade_mb: quantidadeMB,
      destino: clienteNumero,
      estado: "aprovado"
    }
  });

  // Marcar pagamento como aprovado.
  await supabase("pagamentos", {
    method: "PATCH",
    query: `?id=eq.${pagamento.id}`,
    body: {
      estado: "aprovado",
      aprovado_em: agora,
      aprovado_por: numeroAdmin
    }
  });

  const totalMB = Number(clienteAtualizado.total_mb || 0);
  const vip = totalMB >= 5120;

  await sock.sendMessage(jid, {
    text:
      "✅ *COMPRA APROVADA COM SUCESSO!*\n\n" +
      `Cliente: ${clienteNumero}\n` +
      `Quantidade: ${quantidadeMB} MB\n` +
      `Valor: ${formatarMT(valor)}\n` +
      `Total acumulado: ${totalMB} MB\n` +
      `VIP: ${vip ? "SIM ⭐" : "NÃO"}\n\n` +
      "A venda foi registada no sistema."
  });

  await sock.sendMessage(
    `${clienteNumero}@s.whatsapp.net`,
    {
      text:
        "✅ *PAGAMENTO CONFIRMADO!*\n\n" +
        "O teu comprovativo foi aprovado.\n" +
        `Compra registada: ${quantidadeMB} MB.\n\n` +
        "Obrigado por escolher a STARLINK COMERCIAL!"
    }
  ).catch(() => {});
}

// ==========================================
// COMANDOS ADMINISTRATIVOS
// ==========================================

async function executarAdmin(msg, jid, numero, texto) {
  const partes = texto.trim().split(/\s+/);
  const comando = partes[0].toLowerCase();

  if (comando === ".ban") {
    if (!isGrupo(jid)) {
      await sock.sendMessage(jid, {
        text: "Este comando só funciona dentro de um grupo."
      });
      return;
    }

    const contexto = mensagemCitada(msg);

    if (!contexto || !contexto.participant) {
      await sock.sendMessage(jid, {
        text: "Responde à mensagem do membro que pretendes remover usando .ban"
      });
      return;
    }

    const alvo = contexto.participant;

    if (jidNumero(alvo) === NUMERO_BOT) {
      await sock.sendMessage(jid, {
        text: "Não posso remover o próprio bot."
      });
      return;
    }

    try {
      const metadata = await sock.groupMetadata(jid);
      const participantes = metadata.participants || [];

      const botJid = sock.user?.id;
      const botParticipante = participantes.find(
        p => p.id === botJid ||
             jidNumero(p.id) === NUMERO_BOT
      );

      if (!botParticipante?.admin) {
        await sock.sendMessage(jid, {
          text: "❌ Preciso de ser administrador do grupo para remover membros."
        });
        return;
      }

      await sock.groupParticipantsUpdate(
        jid,
        [alvo],
        "remove"
      );

      await sock.sendMessage(jid, {
        text: `🚫 O membro ${alvo.split("@")[0]} foi removido do grupo.`
      });
    } catch (erro) {
      console.error("Erro no .ban:", erro);

      await sock.sendMessage(jid, {
        text: "❌ Não consegui remover o membro. Confirma se sou administrador do grupo."
      });
    }

    return;
  }

  if (comando === ".grupo") {
    if (!isGrupo(jid)) {
      await sock.sendMessage(jid, {
        text: "Este comando só funciona num grupo."
      });
      return;
    }

    const acao = (partes[1] || "").toLowerCase();

    if (acao !== "f" && acao !== "a") {
      await sock.sendMessage(jid, {
        text: "Usa .grupo f para fechar ou .grupo a para abrir."
      });
      return;
    }

    try {
      const metadata = await sock.groupMetadata(jid);
      const botParticipante = metadata.participants.find(
        p => p.id === sock.user?.id ||
             jidNumero(p.id) === NUMERO_BOT
      );

      if (!botParticipante?.admin) {
        await sock.sendMessage(jid, {
          text: "❌ O bot precisa de ser administrador."
        });
        return;
      }

      await sock.groupSettingUpdate(
        jid,
        acao === "f" ? "announcement" : "not_announcement"
      );

      await sock.sendMessage(jid, {
        text: acao === "f"
          ? "🔒 Grupo fechado. Apenas administradores podem enviar mensagens."
          : "🔓 Grupo aberto. Todos podem enviar mensagens."
      });
    } catch (erro) {
      console.error("Erro no comando grupo:", erro);

      await sock.sendMessage(jid, {
        text: "❌ Não foi possível alterar as permissões do grupo."
      });
    }

    return;
  }

  if (comando === ".compra" || comando === ".comprar") {
    const quantidadeMB = converterQuantidade(partes[1]);

    if (!quantidadeMB) {
      await sock.sendMessage(jid, {
        text: "Usa, por exemplo: .compra 2gb ou .compra 400mb"
      });
      return;
    }

    await aprovarCompra(
      msg,
      jid,
      numero,
      quantidadeMB
    );

    return;
  }

  if (comando === ".clientes") {
    const clientes = await supabase("clientes", {
      query: "?select=*&order=total_gasto.desc&limit=50"
    });

    if (!clientes.length) {
      await sock.sendMessage(jid, {
        text: "Ainda não existem clientes registados."
      });
      return;
    }

    const linhas = clientes.map((c, i) =>
      `${i + 1}. ${c.whatsapp}\n` +
      `Compras: ${c.total_compras}\n` +
      `Internet: ${c.total_mb} MB\n` +
      `Gasto: ${formatarMT(c.total_gasto)}`
    );

    await sock.sendMessage(jid, {
      text: "*📋 LISTA DE CLIENTES*\n\n" + linhas.join("\n\n")
    });

    return;
  }

  if (comando === ".vip") {
    const clientes = await supabase("clientes", {
      query: "?total_mb=gte.5120&select=*&order=total_mb.desc"
    });

    if (!clientes.length) {
      await sock.sendMessage(jid, {
        text: "Ainda não existem clientes VIP."
      });
      return;
    }

    const linhas = clientes.map((c, i) =>
      `${i + 1}. ⭐ ${c.whatsapp} — ${c.total_mb} MB`
    );

    await sock.sendMessage(jid, {
      text: "*⭐ CLIENTES VIP — 5 GB OU MAIS*\n\n" +
        linhas.join("\n")
    });

    return;
  }

  if (comando === ".relatorio") {
    const pagamentos = await supabase("pagamentos", {
      query: "?estado=eq.aprovado&select=valor"
    });

    const vendas = await supabase("vendas", {
      query: "?estado=eq.aprovado&select=quantidade_mb"
    });

    const clientes = await supabase("clientes", {
      query: "?select=id"
    });

    const totalMT = pagamentos.reduce(
      (soma, p) => soma + Number(p.valor || 0),
      0
    );

    const totalMB = vendas.reduce(
      (soma, v) => soma + Number(v.quantidade_mb || 0),
      0
    );

    await sock.sendMessage(jid, {
      text:
        "📊 *RELATÓRIO STARLINK COMERCIAL*\n\n" +
        `Clientes registados: ${clientes.length}\n` +
        `Vendas aprovadas: ${vendas.length}\n` +
        `Internet vendida: ${totalMB} MB\n` +
        `Total recebido: ${formatarMT(totalMT)}`
    });

    return;
  }

  await sock.sendMessage(jid, {
    text: "Comando administrativo não reconhecido."
  });
}

// ==========================================
// PROCESSAR MENSAGENS
// ==========================================

async function processar(msg) {
  if (!msg.message || msg.key.fromMe) return;

  const jid = msg.key.remoteJid;
  if (!jid) return;

  const texto = extrairTexto(msg);
  const numero = jidNumero(
    msg.key.participant || jid
  );

  if (!texto) return;

  const comando = texto.trim().toLowerCase();

  // Comandos públicos.
  if (comando === "tabela") {
    await sock.sendMessage(jid, {
      text: TABELA
    });
    return;
  }

  if (comando === "pagamento") {
    await sock.sendMessage(jid, {
      text:
        "💳 *DADOS DE PAGAMENTO — STARLINK COMERCIAL*\n\n" +
        "*M-Pesa*\n" +
        "Número: 841281459\n" +
        "Titular: Linda\n\n" +
        "*E-Mola*\n" +
        "Número: 871199047\n" +
        "Titular: Francisco\n\n" +
        "Depois do pagamento, envia o comprovativo aqui."
    });
    return;
  }

  // Comandos de administrador.
  if (texto.trim().startsWith(".")) {
    if (!isAdmin(numero)) {
      await sock.sendMessage(jid, {
        text: "⛔ Não tens autorização para usar comandos administrativos."
      });
      return;
    }

    try {
      await executarAdmin(msg, jid, numero, texto);
    } catch (erro) {
      console.error("Erro no comando administrativo:", erro);

      await sock.sendMessage(jid, {
        text: "❌ Ocorreu um erro ao executar o comando. Verifica os logs do Render."
      });
    }

    return;
  }

  // Não processar mensagens de grupos como comprovativos.
  if (isGrupo(jid)) return;

  // Reconhecer comprovativos de pagamento.
  const temImagem = Boolean(msg.message.imageMessage);
  const temDocumento = Boolean(msg.message.documentMessage);

  const pareceComprovativo =
    /confirmado|mpesa|m-pesa|e-mola|emola|transa[cç][aã]o|pagamento recebido/i.test(texto);

  if (pareceComprovativo || temImagem || temDo
