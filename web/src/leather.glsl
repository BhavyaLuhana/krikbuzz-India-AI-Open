// An orthographic ray/sphere intersection gives each pixel a true 3D normal.
// All leather, embossing and stitch coordinates rotate in object space.
precision highp float;
in vec2 position;
out vec4 pixel;
uniform vec3 spin;
uniform sampler2D leather;
uniform sampler2D stamp;
uniform float radius;

mat2 turn(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c,s,-s,c);
}

void main() {
  float r = length(position);
  if (r > 1.) discard;
  vec3 normal = vec3(position, sqrt(max(0.,1.-r*r)));
  vec3 p = normal;
  p.xy = turn(-spin.z)*p.xy;
  p.yz = turn(spin.x)*p.yz;
  p.xz = turn(spin.y)*p.xz;

  vec2 uv = vec2(atan(p.x,p.z)/6.2831853, asin(p.y)/3.14159265);
  vec3 grain = texture(leather,uv*vec2(4.,2.)).rgb-.5;
  float mottling = texture(leather,uv*vec2(1.,.5)).r-.5;
  float wear = .95+.17*grain.r+.08*mottling;
  vec3 color = vec3(.695,.046,.083)*wear;
  float gloss = .46;
  vec2 undulation = texture(leather,uv*vec2(.45,.225)).gb-.5;
  float emboss = 0.;

  // Foil pressed into the lower panel.
  vec3 panel = p;
  panel.yz = turn(-.69)*panel.yz;
  vec2 mark = panel.xy*vec2(1.9,-1.9)*.5+.5;
  {
    float gold = texture(stamp,mark).a*step(.6,panel.z);
    color = mix(color, vec3(1.,.78,.43)*(.92+grain.r*.5), gold);
    gloss += gold*.34;
    emboss = -gold*.003;
  }

  float edge = abs(p.y);
  float seam = exp(-edge*edge*850.);
  float join = exp(-edge*edge*34000.);
  float dent = exp(-(edge-.136)*(edge-.136)*2500.);
  float side = smoothstep(.0,.13,edge);
  color *= .99-.59*join-.23*dent-.17*(1.-side);
  // A fine perpendicular join between the four pieces of leather.
  float crossSeam = p.y>0. ? abs(p.x*.74+p.z*.673) : abs(p.z);
  float cut = (1.-smoothstep(.001,.008,crossSeam))*side;
  color *= 1.-cut*.38;

  // Six rows of hand stitching. Curve each short length of thread down
  // into the leather, with a darker puncture and contact shadow.
  float row = clamp(floor((edge-.018)/.039),0.,2.);
  float y = edge-(.0375+.039*row);
  float t = uv.x*76.+row*.22+sign(p.y)*.12;
  float x = fract(t)-.5;
  y += .007*x+.0015*sin(floor(t)*31.+row);
  float d = length(vec2(max(0.,abs(x)-.31)*.082,y));
  float thread = 1.-smoothstep(.007,.011,d);
  float strand = sqrt(max(0.,1.-d*d/.000121));
  float hole = length(vec2((abs(x)-.46)*.082,y));
  color *= 1.-.48*exp(-d*d*2900.)-.4*exp(-hole*hole*6500.);
  vec3 linen = vec3(1.,.88,.67)*(.85+.15*strand+.06*sin(57.*x+300.*y)+grain.r*.18);
  color = mix(color,linen,thread);
  gloss *= 1.-thread*.7;

  float height = .013*seam-.005*join-.004*dent+strand*.009-.003*cut+emboss;
  vec2 slope = vec2(dFdx(height),dFdy(height))*radius;
  vec3 n = normalize(normal-vec3(slope+grain.gb*.155+undulation*.075,0.));
  vec3 light = normalize(vec3(-.48,.68,.53));
  float diffuse = clamp(dot(n,light)*.68+.46,.0,1.);
  float shine = max(0.,dot(n,normalize(light+vec3(0.,0.,1.))));
  vec3 reflectance = color*(vec3(.19,.145,.16)+diffuse*vec3(.86,.9,.91));
  reflectance += vec3(1.,.87,.85)*gloss*(.36*pow(shine,16.)+.67*pow(shine,90.)+.31*pow(shine,290.));
  float rim = pow(1.-normal.z,3.);
  reflectance += (.25*rim+.085*pow(max(0.,dot(n,vec3(.89,.32,.32))),10.))*vec3(1.,.8,.72);
  reflectance += color*.18*pow(max(0.,-normal.y),6.);
  pixel = vec4(reflectance,clamp((1.-r)*radius,0.,1.));
}
