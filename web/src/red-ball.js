import fragment from './leather.glsl?raw';

function foil() {
  const plate = document.createElement('canvas');
  plate.width = plate.height = 512;
  const ctx = plate.getContext('2d');
  ctx.fillStyle = ctx.strokeStyle = 'white';
  ctx.textAlign = 'center';
  ctx.translate(256,256);
  ctx.transform(1,0,-.1,1,0,0);
  ctx.font = '900 78px Arial, sans-serif';
  ctx.letterSpacing = '-4px';
  ctx.fillText('KRIKBUZZ',0,20,390);
  ctx.letterSpacing = '6px';
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.fillText('MATCH  •  T5',0,65);
  for (let i=-1;i<=1;i++) {
    ctx.save();
    ctx.translate(i*53,-83+Math.abs(i)*10);
    ctx.beginPath();
    for (let j=0;j<10;j++) {
      const a = j*Math.PI/5;
      const r = (j%2 ? 11 : 25)*(i===0?1:.72);
      ctx.lineTo(Math.sin(a)*r,-Math.cos(a)*r);
    }
    ctx.fill();
    ctx.restore();
  }
  for (const side of [-1,1]) {
    ctx.fillRect(side*91,-73,side*94,3);
    ctx.fillRect(side*101,-66,side*55,1.5);
    ctx.fillRect(side*121,55,side*56,2);
  }
  return plate;
}

// A small repeatable grain tile provides albedo and two bump channels.
// Generate it once, never in the animation loop.
function leather() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 512;
  const ctx = tile.getContext('2d');
  const pixels = ctx.createImageData(512,512);
  let seed = 823;
  for (let i=0;i<pixels.data.length;i+=4) {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    pixels.data[i] = seed>>8 & 255;
    pixels.data[i+1] = seed>>16 & 255;
    pixels.data[i+2] = seed>>>24;
    pixels.data[i+3] = 255;
  }
  ctx.putImageData(pixels,0,0);
  return tile;
}

export function createBall(canvas) {
  const gl = canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:false,powerPreference:'low-power'});
  if (!gl) return null;
  const program = gl.createProgram();
  const shaders = [];
  const textures = [];
  function dispose() {
    for (const texture of textures) gl.deleteTexture(texture);
    gl.deleteProgram(program);
    for (const shader of shaders) gl.deleteShader(shader);
  }
  function compile(type, code) {
    const shader = gl.createShader(type);
    shaders.push(shader);
    gl.shaderSource(shader,'#version 300 es\n'+code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  function upload(name, source, unit) {
    const texture = gl.createTexture();
    textures.push(texture);
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    if (name==='stamp') {
      for (const direction of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D,direction,gl.CLAMP_TO_EDGE);
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniform1i(gl.getUniformLocation(program,name),unit);
  }
  try {
    compile(gl.VERTEX_SHADER,`
      out vec2 position;
      void main() {
        position = vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
        gl_Position = vec4(position,0.,1.);
      }`);
    compile(gl.FRAGMENT_SHADER,fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    upload('leather',leather(),0);
    upload('stamp',foil(),1);
    const spin = gl.getUniformLocation(program,'spin');
    const radius = gl.getUniformLocation(program,'radius');
    return {
      draw(pitch,yaw,roll,size) {
        if (canvas.width!==size || canvas.height!==size) {
          canvas.width = canvas.height = size;
          gl.viewport(0,0,size,size);
          gl.uniform1f(radius,size/2);
        }
        gl.uniform3f(spin,pitch,yaw,roll);
        gl.drawArrays(gl.TRIANGLES,0,3);
      },
      dispose,
    };
  } catch (error) {
    dispose();
    console.warn('Using the still ball artwork',error.message);
    return null;
  }
}
