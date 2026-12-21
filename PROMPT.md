# Prompt

---

Usuario:

You're building a portfolio management module, part of a personal investments and trading app.

- Construct a simple Portfolio class that has a collection of Stocks. Assume each Stock has a "Current Price" method that receives the last available price. Also, the Portfolio class has a collection of "allocated" Stocks that represents the distribution of the Stocks the Portfolio is aiming (i.e. 40% META, 60% APPL)
- Provide a portfolio rebalance method to know which Stocks should be sold and which ones should be bought to have a balanced Portfolio based on the portfolio's allocation
- Add documentation/comments to understand your thinking process and solution
Antes de escribir código, lista lo que el enunciado deja abierto y qué supuesto tomarías en cada caso. Preguntame solo lo que cambie el diseño, lo demás decídelo y dejamelo escrito.

Usa TS, quiero clean code: piezas chicas con buen nombre, nada de soluciones ingeniosas y nada que no te haya pedido. Los comentarios explican el porqué, no el qué.

---

Usuario:

Van mis respuestas:

- plata con decimales exactos, nunca float. Un error de redondeo no puede hacer que un plan gaste caja que no existe
- los brokers operan en lotes. El tamaño de lote es un parámetro (fracciones o acciones enteras) y el plan nunca se pasa de la caja por redondear
- los targets son sobre el valor total, caja incluida. Caja ociosa también es desvío
- una moneda por portafolio, solo posiciones largas, sin margen. Comisiones e impuestos quedan fuera
- el precio actual es el último y se puede mover: léelo una sola vez por plan
- si tengo una acción que no está en la asignación, se vende completa
- la regla de rebalanceo va detrás de una interfaz. Mañana alguien quiere rebalancear por impuestos o solo con aportes, y eso tiene que ser una clase nueva, no tocar Portfolio

---

Usuario:

Dale. Tests unitarios. No me digas que está listo si no lo corriste y lo testeaste.

---

Usuario:

Lo revisé y funciona, pero es el bare minimum. Ahora quiero llevarlo a un producto de software real.
Ponle una UI encima, usa React, pero deja el motor independiente, que se pueda correr sin necesitar ningún framework.
Precios en vivo con alguna API gratis y sin keys, pero trátala como poco confiable: timeouts, errores por símbolo, y si el usuario escribió un precio, gana el suyo.
Mide antes de optimizar. Usabilidad antes que cantidad de features: accesible, que funcione con teclado y en el celular, y honesta cuando algo está cargando, desactualizado, inválido o es de ejemplo.
Si algo puede romperse, aunque sea bacán, no lo implementes. Lo que busco es un producto estable y sólido. El alcance y el estilo los decides tú; usa mi skill de diseño.

---

Usuario:

Antes de abrir el PR quiero romperlo con adversarial agents.
Testers independientes, solo lectura, cada uno con un foco distinto. Cada hallazgo con evidencia. Pásales las decisiones ya tomadas para que no las vuelvan a discutir, pero nunca tu opinión del código.
Después, un evaluador por reporte que intente refutar cada hallazgo y decida si importa en la práctica y si el arreglo es mínimo y seguro: arreglar, descartar o dejármelo como nota.
Arregla solo lo que sobreviva, con el cambio más chico y un test que falle sin el arreglo. Vuelve a testear hasta que una ronda salga limpia, máximo cuatro.

---

Usuario:

Bien. Antes del push muéstrame qué encontraron, qué arreglaste, qué descartaste y por qué, y qué quedó sin cubrir.
