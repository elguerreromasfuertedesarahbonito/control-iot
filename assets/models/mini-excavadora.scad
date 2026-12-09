// Mini-excavadora articulada. Abre el archivo y pulsa F5 para ver los colores.
// Los mandos del Personalizador reproducen las posiciones de la maqueta 3D.

/* [Articulaciones] */

// Giro de la cabina en grados. Positivo hacia la derecha.
giro_cabina = 0; // [-180:1:180]

// Elevación del brazo en grados.
elevacion_brazo = 12; // [-26:1:48]

// Posición de las zapatas a lo largo de su recorrido, en porcentaje.
fase_oruga_izquierda = 0; // [0:1:100]

// Posición de las zapatas del lado derecho, en porcentaje.
fase_oruga_derecha = 0; // [0:1:100]

/* [Tamaño] */

// Milímetros por unidad del modelo.
escala_mm = 25; // [5:1:100]

/* [Hidden] */

$fn = 32;

amarillo = "#FFB20B";
amarillo_claro = "#FFC73A";
naranja = "#D8750A";
grafito = "#24343C";
negro = "#101B23";
goma = "#172329";
acero = "#9EB4BD";
gris = "#46545E";
vidrio = "#176D85";
parabrisas = "#39A4BB";
reflejo = "#69B8C8";
lente = "#FFA31D";
brillo = "#FFE299";
rojo = "#F24932";

// Coordenadas de la maqueta: X hacia delante, Y hacia arriba y Z a la derecha.
// La rotación al final coloca el modelo sobre el plano XY de OpenSCAD.

function envolver(valor, ciclo) = ((valor % ciclo) + ciclo) % ciclo;

function girar_en_plano(p, angulo) = [
    p.x * cos(angulo) - p.y * sin(angulo),
    p.x * sin(angulo) + p.y * cos(angulo),
    p.z
];

function area_doble(p, i = 0, suma = 0) =
    i == len(p) ? suma :
    let(a = p[i], b = p[(i + 1) % len(p)])
    area_doble(p, i + 1, suma + a.x * b.y - a.y * b.x);

function antihorario(p) = area_doble(p) >= 0 ? p :
    [for (i = [len(p) - 1 : -1 : 0]) p[i]];

function esquinas_redondas(p, radio) = radio == 0 ? p : [
    for (i = [0 : len(p) - 1])
        let(
            actual = p[i],
            anterior = p[(i + len(p) - 1) % len(p)] - actual,
            siguiente = p[(i + 1) % len(p)] - actual,
            a = actual + anterior * min(0.47, radio / norm(anterior)),
            b = actual + siguiente * min(0.47, radio / norm(siguiente))
        )
        for (paso = [0 : 4])
            let(t = paso / 4, s = 1 - t)
            a * (s * s) + actual * (2 * s * t) + b * (t * t)
];

function desplazamiento_bisel(p, i) =
    let(
        anterior = p[i] - p[(i + len(p) - 1) % len(p)],
        siguiente = p[(i + 1) % len(p)] - p[i],
        a = anterior / norm(anterior),
        b = siguiente / norm(siguiente)
    )
    [a.y + b.y, -a.x - b.x] / max(0.16, 1 + a * b);

// Los anillos del bisel siguen también las concavidades del brazo y el cucharón.
module extrusion_biselada(perfil, ancho, bisel) {
    contorno = antihorario(perfil);
    if (bisel <= 0) {
        linear_extrude(height = ancho, center = true, convexity = 10)
            polygon(contorno);
    } else {
        b = min(bisel, 0.45 * ancho);
        n = len(contorno);
        anillos = [
            [-ancho/2, 0],
            [-ancho/2 + b * (1-cos(45)), b * sin(45)],
            [-ancho/2 + b, b],
            [ ancho/2 - b, b],
            [ ancho/2 - b * (1-cos(45)), b * sin(45)],
            [ ancho/2, 0]
        ];
        normales = [for (i = [0 : n - 1]) desplazamiento_bisel(contorno, i)];
        vertices = [
            for (anillo = anillos, i = [0 : n - 1])
                let(p = contorno[i] + normales[i] * anillo[1])
                [p.x, p.y, anillo[0]]
        ];
        caras = concat(
            [[for (i = [0 : n - 1]) i]],
            [
                for (k = [0 : len(anillos) - 2], i = [0 : n - 1])
                    let(a = k*n + i, b = k*n + (i+1) % n)
                    each [[b, a, a+n], [b, a+n, b+n]]
            ],
            [[for (i = [n-1 : -1 : 0]) (len(anillos)-1)*n + i]]
        );
        polyhedron(points = vertices, faces = caras, convexity = 10);
    }
}

module placa(perfil, ancho, radio, bisel, pintura, posicion = [0, 0, 0]) {
    color(pintura)
        translate(posicion)
            extrusion_biselada(esquinas_redondas(perfil, radio), ancho, bisel);
}

module caja(posicion, ancho, alto, fondo, radio, pintura) {
    bisel = min(radio * 0.48, fondo * 0.28, ancho * 0.40, alto * 0.40);
    x = ancho/2 - bisel;
    y = alto/2 - bisel;
    placa([[-x,-y], [x,-y], [x,y], [-x,y]], fondo, radio, bisel, pintura, posicion);
}

module eje(radio, ancho, pintura, posicion = [0,0,0], caras = 32) {
    color(pintura)
        translate(posicion)
            cylinder(r = radio, h = ancho, center = true, $fn = caras);
}

module cilindro_vertical(radio, alto, pintura, posicion) {
    translate(posicion) rotate([-90,0,0]) eje(radio, alto, pintura);
}

module perno(ancho, radio, posicion = [0,0,0]) {
    translate(posicion) {
        eje(radio, ancho, grafito);
        for (lado = [-1,1]) {
            eje(radio * 0.72, 0.052, acero, [0,0,lado*ancho/2]);
            eje(radio * 0.43, 0.055, gris, [0,0,lado*(ancho/2+0.024)], 6);
        }
    }
}

centro_oruga = 1.03;
radio_oruga = 0.36;
tramo_recto = 2 * centro_oruga;
tramo_curvo = PI * radio_oruga;
longitud_oruga = 2 * (tramo_recto + tramo_curvo);
zapatas = 45;
paso_zapata = longitud_oruga / zapatas;
tonos_zapata = ["#29353C", "#323E45", "#27353D"];

function capsula(semilargo, radio) = concat(
    [for (a = [-90 : 9 : 90]) [ semilargo + radio*cos(a), radio*sin(a)]],
    [for (a = [ 90 : 9 : 270]) [-semilargo + radio*cos(a), radio*sin(a)]]
);

// La última coordenada es el ángulo tangente de la zapata.
function punto_oruga(distancia) =
    let(s = envolver(distancia, longitud_oruga))
    s < tramo_recto ? [-centro_oruga+s, radio_oruga, 0] :
    s < tramo_recto + tramo_curvo ?
        let(a = 90 - (s-tramo_recto)/radio_oruga*180/PI)
        [centro_oruga+radio_oruga*cos(a), radio_oruga*sin(a), a-90] :
    s < 2*tramo_recto + tramo_curvo ?
        [centro_oruga-(s-tramo_recto-tramo_curvo), -radio_oruga, -180] :
        let(a = -90-(s-2*tramo_recto-tramo_curvo)/radio_oruga*180/PI)
        [-centro_oruga+radio_oruga*cos(a), radio_oruga*sin(a), a-90];

module rueda_oruga(x, lado, distancia) {
    grande = abs(x) > 0.9;
    radio = grande ? 0.264 : 0.184;
    tornillos = grande ? 6 : 3;
    translate([x, grande ? 0 : -0.035, lado*0.266])
        rotate([0, 0, -distancia/radio*180/PI]) {
            eje(radio, 0.070, negro);
            eje(radio*0.80, 0.078, gris, [0,0,lado*0.018]);
            eje(radio*0.50, 0.091, grande ? naranja : grafito, [0,0,lado*0.036]);
            eje(radio*0.22, 0.105, grande ? amarillo_claro : acero, [0,0,lado*0.048], 6);
            for (i = [0 : tornillos-1])
                let(a = 360*i/tornillos)
                    eje(radio*0.067, 0.027, acero,
                        [cos(a)*radio*0.64, sin(a)*radio*0.64, lado*0.065], 6);
        }
}

module oruga(lado, fase) {
    distancia = envolver(fase,100) * longitud_oruga/100;
    translate([0,0.412,lado*0.83]) {
        placa(capsula(centro_oruga,0.316), 0.48, 0, 0.025, goma);
        placa(capsula(0.99,0.250), 0.060, 0, 0.012, grafito, [0,0,lado*0.243]);

        for (x = [-1.03,-0.54,0,0.54,1.03])
            rueda_oruga(x, lado, distancia);

        for (i = [0 : zapatas-1])
            let(p = punto_oruga(i*paso_zapata + distancia))
                translate([p.x,p.y,0]) rotate([0,0,p.z]) {
                    caja([0,0,0], paso_zapata-0.014, 0.075, 0.53, 0.023, tonos_zapata[i%3]);
                    caja([0,0.040,0], 0.044, 0.019, 0.458, 0.013, "#3C4C52");
                }
    }
}

module tren_de_rodaje() {
    oruga(-1, fase_oruga_izquierda);
    oruga(1, fase_oruga_derecha);
    caja([0,0.58,0], 2.34, 0.29, 1.64, 0.13, grafito);
    caja([1.17,0.59,0], 0.11, 0.18, 1.16, 0.045, gris);
    cilindro_vertical(0.68, 0.14, grafito, [0,0.80,0]);
    cilindro_vertical(0.60, 0.19, negro, [0,0.91,0]);
    for (a = [0 : 360/32 : 359])
        translate([cos(a)*0.596,0.91,sin(a)*0.596])
            rotate([0,-a,0]) caja([0,0,0], 0.040, 0.076, 0.055, 0.009, gris);
    cilindro_vertical(0.57, 0.085, naranja, [0,1.021,0]);
}

module baliza() {
    cilindro_vertical(0.148, 0.045, grafito, [0,0.020,0]);
    cilindro_vertical(0.116, 0.018, amarillo_claro, [0,0.048,0]);
    cilindro_vertical(0.114, 0.114, lente, [0,0.085,0]);
    color(lente) translate([0,0.139,0]) scale([1,0.48,1]) sphere(r = 0.114);
    color(brillo) translate([0.070,0.146,0.073]) sphere(r = 0.023);
}

module cabina() {
    placa([
        [-0.93,0.32],[0.41,0.32],[0.48,0.85],[0.36,1.50],
        [0.22,1.67],[-0.73,1.67],[-0.86,1.51],[-0.95,0.65]
    ], 0.88, 0.13, 0.052, grafito);

    for (lado = [-1,1]) {
        placa([[-0.77,0.81],[0.29,0.81],[0.20,1.45],[0.09,1.54],[-0.66,1.54]],
            0.049, 0.087, 0.016, vidrio, [0,0,lado*0.443]);
        placa([[-0.63,0.86],[-0.49,0.86],[-0.19,1.49],[-0.31,1.49]],
            0.003, 0.008, 0, reflejo, [0,0,lado*0.468]);
        placa([[-0.42,0.86],[-0.36,0.86],[-0.06,1.49],[-0.12,1.49]],
            0.003, 0.005, 0, reflejo, [0,0,lado*0.468]);
        translate([-0.50,1.17,lado*0.467]) rotate([0,0,-2.58])
            caja([0,0,0], 0.042, 0.68, 0.038, 0.013, grafito);
        placa([[-0.81,0.42],[0.29,0.42],[0.33,0.73],[-0.81,0.73]],
            0.046, 0.065, 0.013, amarillo, [0,0,lado*0.442]);
        caja([0.15,0.646,lado*0.477], 0.17, 0.049, 0.044, 0.023, negro);
    }

    translate([0.476,1.145,0]) rotate([0,0,9.86]) {
        translate([0.007,0,0]) rotate([0,90,0])
            caja([0,0,0], 0.72, 0.64, 0.055, 0.14, parabrisas);
        translate([0.035,0.03,-0.19]) rotate([0,90,0]) rotate([0,0,-12.6])
            caja([0,0,0], 0.058, 0.44, 0.005, 0.021, reflejo);
    }

    translate([-0.959,1.118,0]) rotate([0,0,-5.73]) rotate([0,90,0])
        caja([0,0,0], 0.60, 0.55, 0.045, 0.11, vidrio);

    caja([-0.263,1.650,0], 1.28, 0.17, 1.00, 0.12, amarillo);
    caja([-0.278,1.720,0], 1.14, 0.095, 0.89, 0.075, amarillo_claro);
    caja([0.26,1.590,0.27], 0.139, 0.090, 0.20, 0.031, grafito);
    caja([0.337,1.593,0.27], 0.023, 0.051, 0.137, 0.017, brillo);
    translate([-0.51,1.758,0.105]) baliza();
}

module carroceria() {
    caja([-0.10,0.115,0], 2.03, 0.25, 1.77, 0.19, grafito);
    caja([-0.11,0.237,0], 2.05, 0.18, 1.79, 0.14, amarillo);
    caja([-0.52,0.48,0.437], 1.15, 0.61, 0.88, 0.15, amarillo);
    caja([-0.61,0.697,0.436], 0.80, 0.13, 0.77, 0.09, amarillo_claro);
    caja([-0.55,0.49,0.883], 0.65, 0.30, 0.050, 0.085, naranja);
    for (i = [0:3])
        caja([-0.55,0.411+i*0.048,0.912], 0.49-i*0.017, 0.027, 0.018, 0.010, grafito);
    for (z = [-0.58,0.58]) {
        caja([-1.117,0.262,z], 0.038, 0.098, 0.21, 0.045, grafito);
        caja([-1.143,0.267,z], 0.032, 0.056, 0.15, 0.023, rojo);
    }
    caja([0.54,0.37,-0.56], 0.30, 0.09, 0.46, 0.048, grafito);
    caja([0.60,0.244,-0.58], 0.33, 0.084, 0.34, 0.032, gris);
    translate([0,0,-0.42]) cabina();
}

// El eje del codo avanza 0,27 unidades en X respecto al perfil original.
// Así los dientes del cucharón invertido libran las orugas al bajar el brazo.
alargamiento = 0.27;
function extender_x(x) = x + max(0,x)*alargamiento/1.20;
function extender_perfil(p) = [for (v = p) [extender_x(v.x),v.y]];

module hidraulico(inicio, fin, radio, largo_camisa) {
    vector = fin - inicio;
    largo = norm(vector);
    camisa = min(largo*0.78, largo_camisa);
    angulo = acos(vector.z/largo);
    eje_giro = [-vector.y,vector.x,0];
    translate(inicio) rotate(a = angulo, v = eje_giro) {
        eje(radio, camisa, grafito, [0,0,camisa/2]);
        eje(radio*1.13, 0.063, gris, [0,0,camisa]);
        eje(radio*0.58, largo-camisa+0.023, acero, [0,0,(largo+camisa)/2]);
    }
}

module cucharon() {
    // El fondo curvo sigue abajo y la boca con los dientes queda hacia -X.
    mirror([1,0,0]) {
        placa([
            [-0.13,0.089],[-0.28,-0.048],[-0.33,-0.19],[-0.27,-0.33],
            [-0.10,-0.399],[0.23,-0.373],[0.42,-0.272],[0.38,-0.224],
            [0.21,-0.303],[-0.09,-0.33],[-0.22,-0.275],[-0.262,-0.174],
            [-0.217,-0.062],[-0.086,0.051]
        ], 0.53, 0.059, 0.015, gris);

        for (lado = [-1,1]) {
            placa([
                [-0.10,0.11],[0.094,0.066],[0.151,-0.056],[0.255,-0.152],
                [0.422,-0.265],[0.226,-0.378],[-0.116,-0.407],
                [-0.287,-0.323],[-0.333,-0.175],[-0.274,-0.041]
            ], 0.075, 0.062, 0.023, grafito, [0,0,lado*0.256]);
            placa([
                [-0.15,-0.076],[-0.212,-0.183],[-0.160,-0.282],[0.11,-0.299],
                [0.267,-0.264],[0.092,-0.349],[-0.133,-0.365],[-0.260,-0.298],[-0.280,-0.171]
            ], 0.015, 0.036, 0.005, gris, [0,0,lado*0.296]);
        }
        for (z = [-0.207,-0.071,0.071,0.207])
            placa([[0.277,-0.321],[0.427,-0.244],[0.554,-0.237],[0.524,-0.309],[0.34,-0.37]],
                0.095, 0.027, 0.014, naranja, [0,0,z]);
    }
}

module balancin(angulo_cucharon) {
    placa([
        [-0.12,-0.07],[-0.12,0.109],[0.20,0.136],[0.65,0.086],
        [1.10,0.060],[1.13,-0.067],[0.99,-0.102],[0.29,-0.131]
    ], 0.246, 0.068, 0.029, amarillo_claro);
    perno(0.356, 0.104);
    perno(0.316, 0.079, [1.05,0,0]);
    eje(0.067, 0.087, naranja, [0.43,0.062,0.202]);
    eje(0.038, 0.057, acero, [0.43,0.062,0.248], 6);
    translate([1.05,0,0]) rotate([0,0,angulo_cucharon]) cucharon();
}

module brazo(elevacion) {
    apoyo = [0.53,0.54,0.51];
    codo = [extender_x(1.20),0.683,0];
    giro_balancin = -67 + elevacion*0.29;
    giro_cucharon = -5 + elevacion*0.08;
    angulo_codo = giro_balancin-elevacion;
    base_principal = [0.697,0.29,0.743];
    x_vastago = extender_x(0.68);
    ojo_principal = [x_vastago,0.49,0.233];
    base_secundaria = [extender_x(0.814),0.711,0.202];

    hidraulico(base_principal, apoyo+girar_en_plano(ojo_principal,elevacion), 0.069, 0.54);
    eje(0.100, 0.11, naranja, base_principal-[0,0,0.020]);
    eje(0.062, 0.068, acero, base_principal+[0,0,0.040], 6);

    translate(apoyo) {
        for (lado = [-1,1])
            placa([[-0.22,-0.24],[0.21,-0.24],[0.15,0.07],[0.01,0.15],[-0.15,0.08]],
                0.105, 0.064, 0.022, naranja, [0,0,lado*0.21]);
        perno(0.52, 0.125);

        rotate([0,0,elevacion]) {
            placa(extender_perfil([
                [-0.17,-0.10],[-0.11,0.14],[0.15,0.19],[0.48,0.56],
                [0.77,0.78],[1.20,0.85],[1.35,0.75],[1.32,0.57],
                [1.13,0.53],[0.86,0.50],[0.58,0.33],[0.26,-0.13],[0.001,-0.18]
            ]), 0.31, 0.085, 0.037, amarillo);
            for (lado = [-1,1])
                placa(extender_perfil([[0.43,0.38],[0.72,0.64],[1.04,0.72],[1.05,0.65],
                    [0.75,0.55],[0.48,0.28]]), 0.016, 0.033, 0.005, amarillo_claro,
                    [0,0,lado*0.160]);
            eje(0.080, 0.090, naranja, [x_vastago,0.49,0.195]);
            eje(0.047, 0.068, acero, [x_vastago,0.49,0.241], 6);
            eje(0.066, 0.077, grafito, base_secundaria);
            hidraulico(base_secundaria, codo+girar_en_plano([0.43,0.062,0.202],angulo_codo),
                0.049, 0.34);
            translate(codo) rotate([0,0,angulo_codo])
                balancin(giro_cucharon-giro_balancin);
        }
    }
}

scale(escala_mm) rotate([90,0,0]) {
    tren_de_rodaje();
    translate([0,1.06,0]) rotate([0,-giro_cabina,0]) {
        carroceria();
        brazo(elevacion_brazo);
    }
}
