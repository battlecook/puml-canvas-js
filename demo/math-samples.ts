export interface MathSample {
  readonly title: string;
  readonly source: string;
}

export const SAMPLES_MATH_LIST: ReadonlyArray<MathSample> = [
  {
    title: '1. AsciiMath',
    source: String.raw`@startmath
f(t)=(a_0)/2 + sum_(n=1)^ooa_ncos((npit)/L)+sum_(n=1)^oo b_n\ sin((npit)/L)
@endmath`,
  },
  {
    title: '2. LaTeX',
    source: String.raw`@startlatex
\sum_{i=0}^{n-1} (a_i + b_i^2)
@endlatex`,
  },
  {
    title: '3. AsciiMath matrices and cases',
    source: String.raw`@startmath
[[a,b],[c,d]]((x),(y)) = ((ax+by),(cx+dy)), \ abs(x) = {(x, if x>=0),(-x, if x<0):}
@endmath`,
  },
  {
    title: '4. LaTeX equations',
    source: String.raw`@startlatex
\begin{aligned}
\nabla\times\vec{B} &= \mu_0\left(\vec{J}+\varepsilon_0\frac{\partial\vec{E}}{\partial t}\right) \\
\oint_C f\,dz &= 2\pi i\sum_k \operatorname{Res}(f,a_k)
\end{aligned}
@endlatex`,
  },
  {
    title: '5. LaTeX matrices, roots and brackets',
    source: String.raw`@startlatex
\begin{pmatrix}1&0\\0&1\end{pmatrix}
\quad \sqrt[3]{x+\sqrt{y}}
\quad \binom{n}{k}
\quad \left\{\frac{a}{\frac{b}{c}}\right\}
\quad \overbrace{a+\cdots+a}^{n}
@endlatex`,
  },
  {
    title: '6. Colours and scale',
    source: String.raw`@startlatex
scale 2
backgroundcolor #FFFFEE
color darkblue
e^{i\pi} + \textcolor{red}{1} = 0
@endlatex`,
  },
  {
    title: '7. Formulas in an activity diagram',
    source: String.raw`@startuml
:<math>int_0^1f(x)dx</math>;
:<math>x^2+y_1+z_12^34</math>;
note right
Try also
<math>d/dxf(x)=lim_(h->0)(f(x+h)-f(x))/h</math>
<latex>P(y|\mathbf{x}) \mbox{ or } f(\mathbf{x})+\epsilon</latex>
end note
@enduml`,
  },
  {
    title: '8. Formulas in a sequence diagram',
    source: String.raw`@startuml
Bob -> Alice : Can you solve: <math>ax^2+bx+c=0</math>
Alice --> Bob: <math>x = (-b+-sqrt(b^2-4ac))/(2a)</math>
@enduml`,
  },
  {
    title: '9. Formulas in a class diagram',
    source: String.raw`@startuml
title Area <math>pi r^2</math>
class Circle {
  +radius
  +area() = <math>pi r^2</math>
}
note left of Circle : <latex>\int_0^{2\pi}\frac{r^2}{2}\,d\varphi</latex>
@enduml`,
  },
];
