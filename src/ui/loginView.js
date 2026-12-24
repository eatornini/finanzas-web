import { el, limpiar } from "./dom.js";
import { iniciarSesion, iniciarConGoogle, registrarse, enviarResetPassword } from "../auth.js";
import { validarRegistro } from "../logic/cuentas.js";
import {
  camaraIcono,
  graficoIcono,
  graficoTortaIcono,
  sobreIcono,
  candadoIcono,
  ojoIcono,
  ojoTachadoIcono,
  usuarioMasIcono,
  flechaDer,
  logoAppIcono,
  googleLogo,
} from "./iconos.js";

// Vista de acceso con tres modos dentro de la misma tarjeta .login:
//   login    → email + contraseña
//   registro → crear cuenta (queda pendiente de aprobación)
//   reset    → pedir enlace de recuperación por email
// En escritorio, .login-pagina compone tres columnas independientes:
// identidad de Finanzas | ilustración financiera (HTML/CSS, sin imágenes) |
// tarjeta del formulario. En pantallas angostas se apilan verticalmente.
export function montarLogin(contenedor) {
  limpiar(contenedor);
  // Pantalla de acceso siempre en modo claro, sin importar el tema guardado
  // o el del sistema. El shell restaura el tema real al iniciar sesión.
  document.documentElement.dataset.tema = "claro";

  const form = el("form", { class: "login" });
  contenedor.append(
    el("div", { class: "login-pagina" }, [
      columnaIdentidad(),
      columnaIlustracion(),
      el("div", { class: "login-form-col" }, [form, pieLegal()]),
    ])
  );

  let modo = location.hash === "#registro" ? "registro" : "login";
  let cargando = false;
  let campos = {};

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (cargando) return;
    if (modo === "login") await enviarLogin();
    else if (modo === "registro") await enviarRegistro();
    else await enviarReset();
  });

  // --- helpers de construcción -------------------------------------------------

  let idSeqCampo = 0;

  // Campo con label arriba + icono embebido dentro del borde del input.
  // Si type es "password" agrega un botón de mostrar/ocultar contraseña.
  function campoConIcono({ label, fabricaIcono, type, placeholder, autocomplete }) {
    const id = `login-campo-${++idSeqCampo}`;
    const input = el("input", {
      id,
      type,
      placeholder,
      autocomplete,
      required: "true",
    });
    const hijos = [el("span", { class: "login-campo-icono" }, [fabricaIcono()]), input];

    if (type === "password") {
      const toggle = el(
        "button",
        { type: "button", class: "login-campo-toggle", "aria-label": "Mostrar contraseña" },
        [ojoIcono()]
      );
      toggle.addEventListener("click", () => {
        const visible = input.type === "text";
        input.type = visible ? "password" : "text";
        limpiar(toggle);
        toggle.append(visible ? ojoIcono() : ojoTachadoIcono());
        toggle.setAttribute("aria-label", visible ? "Mostrar contraseña" : "Ocultar contraseña");
      });
      hijos.push(toggle);
    }

    const campo = el("div", { class: "login-campo" }, [
      el("label", { for: id, class: "login-campo-label", text: label }),
      el("div", { class: "login-campo-caja" }, hijos),
    ]);
    return { campo, input };
  }

  function enlace(texto, destino) {
    return el("button", {
      type: "button",
      class: "login-enlace",
      text: texto,
      onClick: () => {
        modo = destino;
        render();
      },
    });
  }

  function botonEnvio(texto, fabricaIcono) {
    const hijos = [el("span", { text: texto })];
    if (fabricaIcono) hijos.push(fabricaIcono());
    return el("button", { type: "submit", class: "boton--primario login-boton-primario" }, hijos);
  }

  // Botón secundario con contorno ("Crear cuenta" / "Iniciar sesión") bajo
  // un divisor con texto, como cierre alternativo del formulario.
  function pieAlternativo(pregunta, textoBoton, fabricaIcono, destino) {
    const hijos = [];
    if (fabricaIcono) hijos.push(fabricaIcono());
    hijos.push(el("span", { text: textoBoton }));
    const boton = el(
      "button",
      { type: "button", class: "boton--secundario login-boton-secundario" },
      hijos
    );
    boton.addEventListener("click", () => {
      modo = destino;
      render();
    });
    return [
      el("div", { class: "login-divisor" }, [el("span", { text: pregunta })]),
      boton,
    ];
  }

  // Divisor "o" + botón "Continuar con Google". Sirve tanto para entrar como
  // para crear cuenta: si el email no existe, Supabase la crea (pendiente).
  function bloqueGoogle() {
    const boton = el(
      "button",
      { type: "button", class: "boton--secundario login-boton-google" },
      [googleLogo(), el("span", { text: "Continuar con Google" })]
    );
    boton.addEventListener("click", async () => {
      if (cargando) return;
      limpiarMensajes();
      cargando = true;
      boton.disabled = true;
      try {
        await iniciarConGoogle();
        // El navegador sale hacia Google; no hay nada más que hacer acá.
      } catch (_e) {
        error.textContent = "No se pudo conectar con Google. Intenta de nuevo.";
        cargando = false;
        boton.disabled = false;
      }
    });
    return [el("div", { class: "login-divisor" }, [el("span", { text: "o" })]), boton];
  }

  const error = el("p", { class: "error", role: "alert" });
  const aviso = el("p", { class: "login-aviso" });

  function limpiarMensajes() {
    error.textContent = "";
    aviso.textContent = "";
  }

  function setCargando(boton, activo, textoBase, fabricaIcono) {
    cargando = activo;
    boton.disabled = activo;
    limpiar(boton);
    if (activo) {
      boton.append(el("span", { text: "Un momento…" }));
      return;
    }
    boton.append(el("span", { text: textoBase }));
    if (fabricaIcono) boton.append(fabricaIcono());
  }

  // --- render por modo -------------------------------------------------------

  function render() {
    limpiar(form);
    limpiarMensajes();
    if (modo === "registro") return pintarRegistro();
    if (modo === "reset") return pintarReset();
    return pintarLogin();
  }

  function pintarLogin() {
    const { campo: campoEmail, input: email } = campoConIcono({
      label: "Correo electrónico",
      fabricaIcono: sobreIcono,
      type: "email",
      placeholder: "tu@email.com",
      autocomplete: "username",
    });
    const { campo: campoPass, input: pass } = campoConIcono({
      label: "Contraseña",
      fabricaIcono: candadoIcono,
      type: "password",
      placeholder: "••••••••",
      autocomplete: "current-password",
    });
    const boton = botonEnvio("Entrar", flechaDer);
    form.append(
      el("h1", { text: "Inicia sesión" }),
      campoEmail,
      campoPass,
      el("div", { class: "login-olvido" }, [enlace("¿Olvidaste tu contraseña?", "reset")]),
      boton,
      ...bloqueGoogle(),
      error,
      ...pieAlternativo("¿No tienes una cuenta?", "Crear cuenta", usuarioMasIcono, "registro")
    );
    campos = { email, pass, boton };
  }

  function pintarRegistro() {
    const { campo: campoEmail, input: email } = campoConIcono({
      label: "Correo electrónico",
      fabricaIcono: sobreIcono,
      type: "email",
      placeholder: "tu@email.com",
      autocomplete: "username",
    });
    const { campo: campoPass, input: pass } = campoConIcono({
      label: "Contraseña",
      fabricaIcono: candadoIcono,
      type: "password",
      placeholder: "••••••••",
      autocomplete: "new-password",
    });
    const { campo: campoPass2, input: pass2 } = campoConIcono({
      label: "Repetir contraseña",
      fabricaIcono: candadoIcono,
      type: "password",
      placeholder: "••••••••",
      autocomplete: "new-password",
    });
    const boton = botonEnvio("Crear cuenta");
    form.append(
      el("h1", { text: "Crear cuenta" }),
      campoEmail,
      campoPass,
      campoPass2,
      boton,
      ...bloqueGoogle(),
      error,
      aviso,
      ...pieAlternativo("¿Ya tienes cuenta?", "Iniciar sesión", null, "login")
    );
    campos = { email, pass, pass2, boton };
  }

  function pintarReset() {
    const { campo: campoEmail, input: email } = campoConIcono({
      label: "Correo electrónico",
      fabricaIcono: sobreIcono,
      type: "email",
      placeholder: "tu@email.com",
      autocomplete: "username",
    });
    const boton = botonEnvio("Enviarme el enlace");
    form.append(
      el("h1", { text: "Recuperar contraseña" }),
      el("p", { class: "login-nota", text: "Te enviaremos un enlace para crear una contraseña nueva." }),
      campoEmail,
      boton,
      error,
      aviso,
      el("div", { class: "login-cambiar" }, [enlace("Volver a iniciar sesión", "login")])
    );
    campos = { email, boton };
  }

  // --- envíos --------------------------------------------------------------

  async function enviarLogin() {
    const { email, pass, boton } = campos;
    limpiarMensajes();
    setCargando(boton, true, "Entrar");
    try {
      await iniciarSesion(email.value.trim(), pass.value);
      // El router reacciona vía alCambiarSesion.
    } catch (e) {
      error.textContent = "No se pudo iniciar sesión. Revisa tus datos.";
      setCargando(boton, false, "Entrar", flechaDer);
    }
  }

  async function enviarRegistro() {
    const { email, pass, pass2, boton } = campos;
    limpiarMensajes();
    const v = validarRegistro({ email: email.value.trim(), pass: pass.value, pass2: pass2.value });
    if (!v.ok) {
      error.textContent = v.error;
      return;
    }
    setCargando(boton, true, "Crear cuenta");
    try {
      await registrarse(email.value.trim(), pass.value);
      // Éxito: dejar solo el mensaje y el enlace de vuelta.
      limpiar(form);
      form.append(
        el("h1", { text: "Registro recibido" }),
        el("p", {
          class: "login-aviso",
          text: "Un administrador debe aprobar tu cuenta antes de que puedas entrar. Te avisaremos cuando esté lista.",
        }),
        el("div", { class: "login-cambiar" }, [enlace("Volver a iniciar sesión", "login")])
      );
    } catch (e) {
      const ya = /registered|already/i.test(e?.message || "");
      error.textContent = ya
        ? "Ya existe una cuenta con ese email."
        : "No se pudo crear la cuenta. Intenta de nuevo.";
      setCargando(boton, false, "Crear cuenta");
    }
  }

  async function enviarReset() {
    const { email, boton } = campos;
    limpiarMensajes();
    setCargando(boton, true, "Enviarme el enlace");
    try {
      await enviarResetPassword(email.value.trim());
    } catch (_e) {
      // No se distingue el caso "email no existe" para no filtrar cuentas.
    }
    aviso.textContent =
      "Si el email corresponde a una cuenta, te enviamos un enlace para restablecer la contraseña.";
    setCargando(boton, false, "Enviarme el enlace");
  }

  render();
}

// --- Las tres columnas de la página de acceso -------------------------------
// En escritorio (.login-pagina en grid) quedan una al lado de otra:
// identidad | ilustración | formulario. En pantallas angostas (flex column)
// se apilan con orden identidad → formulario → ilustración vía `order` en
// el CSS, así el login queda arriba y la ilustración es lo último.

function columnaIdentidad() {
  return el("div", { class: "login-identidad", "aria-hidden": "true" }, [
    el("div", { class: "login-marca" }, [
      el("span", { class: "login-marca-logo" }, [logoAppIcono()]),
      el("div", { class: "login-marca-txt" }, [
        el("span", { class: "login-marca-nombre", text: "Finanzas" }),
        el("span", { class: "login-marca-tagline", text: "Controla tu dinero" }),
      ]),
    ]),
    el("div", { class: "login-hero" }, [
      el("h2", { class: "login-hero-titulo" }, ["Cuánto entró, cuánto salió y cuánto queda"]),
      el("p", {
        class: "login-hero-sub",
        text:
          "Anota tus ingresos y gastos en pesos y revisa el saldo de cada semana, mes o año.",
      }),
    ]),
    el("ul", { class: "login-features" }, [
      featureItem(camaraIcono, "Comprobantes", "Lee el monto y el comercio desde una foto"),
      featureItem(graficoIcono, "Real y estimado", "Compara lo que planeaste con lo que gastaste"),
      featureItem(graficoTortaIcono, "Categorías", "Crea las tuyas y mira en qué se va el dinero"),
    ]),
  ]);
}

function columnaIlustracion() {
  return el("div", { class: "login-ilu-col", "aria-hidden": "true" }, [cartolaEjemplo()]);
}

// Texto legal bajo la tarjeta del formulario. Son spans con el color de
// enlace (no <a>) porque todavía no existen páginas de términos/privacidad;
// es solo el cierre visual que muestra la referencia de diseño.
function pieLegal() {
  return el("p", { class: "login-legal" }, [
    el("span", { text: "Al continuar, aceptas nuestros " }),
    el("span", { class: "login-legal-enlace", text: "Términos de uso" }),
    el("span", { text: " y " }),
    el("span", { class: "login-legal-enlace", text: "Política de privacidad" }),
    el("span", { text: "." }),
  ]);
}

function featureItem(fabricaIcono, titulo, desc) {
  return el("li", { class: "login-feature" }, [
    el("span", { class: "login-feature-icono" }, [fabricaIcono()]),
    el("div", { class: "login-feature-txt" }, [
      el("span", { class: "login-feature-titulo", text: titulo }),
      el("span", { class: "login-feature-desc", text: desc }),
    ]),
  ]);
}

// Cartola de ejemplo: movimientos de un mes con línea punteada de boleta y el
// saldo en la misma tarjeta azul de la app. Decorativa, sin imágenes; el
// saldo es la suma exacta de las filas.
function cartolaEjemplo() {
  return el("div", { class: "cartola" }, [
    el("div", { class: "cartola-cabecera" }, [
      el("span", { text: "Movimientos del mes" }),
      el("span", { class: "cartola-nota", text: "Ejemplo" }),
    ]),
    el("div", { class: "cartola-filas" }, [
      filaCartola("Sueldo", "+ $1.250.000", true),
      filaCartola("Arriendo", "− $420.000"),
      filaCartola("Supermercado", "− $184.300"),
      filaCartola("Cuentas básicas", "− $56.070"),
      filaCartola("Transporte", "− $48.200"),
    ]),
    el("div", { class: "cartola-saldo" }, [
      el("span", { text: "Saldo disponible" }),
      el("span", { class: "cartola-saldo-valor", text: "$541.430" }),
    ]),
  ]);
}

function filaCartola(nombre, monto, esIngreso = false) {
  return el("div", { class: "cartola-fila" }, [
    el("span", { text: nombre }),
    el("span", { class: "linea-boleta" }),
    el("span", { class: `cartola-monto${esIngreso ? " cartola-monto--ingreso" : ""}`, text: monto }),
  ]);
}
