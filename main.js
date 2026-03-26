

import * as THREE from 'https://esm.sh/three@0.160.0';

// CONFIGURAÇÕES DE ALTO NÍVEL
const SIM_RES = 128; // Resolução da simulação (128x128 é o "sweet spot" para mobile)
const DYE_RES = 512; // Resolução visual das cores
const VISCOSITY = 0.98;
const MOUSE_STRENGTH = 10.0;

let renderer, scene, camera;
let vao, advectionShader, displayShader;
let fboVelocityA, fboVelocityB, fboDensityA, fboDensityB;
let touches = [];

function init() {
    renderer = new THREE.WebGLRenderer({ 
        canvas: document.getElementById('fluid-canvas'),
        antialias: false, 
        powerPreference: "high-performance" 
    });
    renderer.setSize(window.innerWidth, window.innerHeight);

    // Criando os Buffers de Memória na GPU (Ping-Pong)
    fboVelocityA = createFBO(SIM_RES);
    fboVelocityB = createFBO(SIM_RES);
    fboDensityA = createFBO(DYE_RES);
    fboDensityB = createFBO(DYE_RES);

    setupScene();
    setupEventListeners();
    animate();
}

function createFBO(res) {
    return new THREE.WebGLRenderTarget(res, res, {
        type: THREE.HalfFloatType, // Alta precisão para física sem pesar
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter
    });
}

function setupScene() {
    scene = new THREE.Scene();
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // Shader de Advecção (O movimento do fluido)
    const vertexShader = `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = vec4(position, 1.0);
        }
    `;

    const advectionFrag = `
        precision highp float;
        uniform sampler2D tVelocity;
        uniform sampler2D tSource;
        uniform vec2 uTouchPos;
        uniform vec2 uTouchDir;
        uniform float uDt;
        uniform float uViscosity;
        varying vec2 vUv;

        void main() {
            // 1. Advecção: Onde o fluido estava antes de chegar aqui?
            vec2 vel = texture2D(tVelocity, vUv).xy;
            vec2 oldUv = vUv - vel * uDt;
            vec4 color = texture2D(tSource, oldUv) * uViscosity;

            // 2. Interação: Adiciona força baseada no toque
            float dist = distance(vUv, uTouchPos);
            float radius = 0.05;
            if(dist < radius) {
                float force = (1.0 - dist/radius) * 0.1;
                color.xyz += vec3(uTouchDir * force, force);
            }

            gl_FragColor = color;
        }
    `;

    // Material para processar a física
    advectionShader = new THREE.ShaderMaterial({
        uniforms: {
            tVelocity: { value: null },
            tSource: { value: null },
            uTouchPos: { value: new THREE.Vector2(-1, -1) },
            uTouchDir: { value: new THREE.Vector2(0, 0) },
            uDt: { value: 0.016 },
            uViscosity: { value: VISCOSITY }
        },
        vertexShader,
        fragmentShader: advectionFrag
    });

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), advectionShader);
    scene.add(mesh);
}

function setupEventListeners() {
    const handleTouch = (e) => {
        const touch = e.touches ? e.touches[0] : e;
        const x = touch.clientX / window.innerWidth;
        const y = 1.0 - (touch.clientY / window.innerHeight);
        
        const lastPos = advectionShader.uniforms.uTouchPos.value.clone();
        advectionShader.uniforms.uTouchPos.value.set(x, y);
        
        const dir = new THREE.Vector2(x - lastPos.x, y - lastPos.y);
        advectionShader.uniforms.uTouchDir.value.copy(dir.multiplyScalar(MOUSE_STRENGTH));
    };

    window.addEventListener('mousemove', handleTouch);
    window.addEventListener('touchmove', (e) => {
        e.preventDefault();
        handleTouch(e);
    }, { passive: false });
}

function animate() {
    requestAnimationFrame(animate);

    // PASSO 1: Atualiza a Velocidade (Ping-Pong)
    advectionShader.uniforms.tVelocity.value = fboVelocityA.texture;
    advectionShader.uniforms.tSource.value = fboVelocityA.texture;
    renderer.setRenderTarget(fboVelocityB);
    renderer.render(scene, camera);
    [fboVelocityA, fboVelocityB] = [fboVelocityB, fboVelocityA]; // Swap!

    // PASSO 2: Atualiza a Densidade/Cor
    advectionShader.uniforms.tVelocity.value = fboVelocityA.texture;
    advectionShader.uniforms.tSource.value = fboDensityA.texture;
    renderer.setRenderTarget(fboDensityB);
    renderer.render(scene, camera);
    [fboDensityA, fboDensityB] = [fboDensityB, fboDensityA]; // Swap!

    // PASSO 3: Renderiza para a Tela
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);

    // Decaimento suave do toque para não ficar "preso"
    advectionShader.uniforms.uTouchDir.value.multiplyScalar(0.9);
}

init();
