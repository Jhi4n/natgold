import { ArrowUpRight, Plus } from 'lucide-react';

type ProductGuide = { name: string; fit: string; tip: string };
type Category = {
  name: string;
  summary: string;
  image?: string;
  products: ProductGuide[];
};

const categories: Category[] = [
  {
    name: 'Pomadas',
    summary: 'Definición y acabado',
    image: '/ritual/pomada.jpg',
    products: [
      { name: 'Pomada al agua', fit: 'Para peinados marcados, como el side part o el slick back.', tip: 'Reparte una pequeña cantidad con las manos y termina con un peine.' },
      { name: 'Pomada mate', fit: 'Para definir el peinado con poco brillo.', tip: 'Aplícala sobre el cabello seco y distribúyela primero desde la parte de atrás.' },
    ],
  },
  {
    name: 'Ceras',
    summary: 'Control flexible',
    image: '/ritual/cera.jpg',
    products: [
      { name: 'Cera moldeable', fit: 'Para dar forma a cabello corto o medio y retocarlo durante el día.', tip: 'Calienta un poco entre las palmas y aplícala por secciones, dando forma con los dedos.' },
    ],
  },
  {
    name: 'Polvos texturizantes',
    summary: 'Volumen y textura',
    image: '/ritual/polvo.jpg',
    products: [
      { name: 'Polvo voluminizador', fit: 'Para levantar la raíz y separar mechones en cortes como el crop.', tip: 'Sobre el cabello seco, pon un poco en la raíz y levántala con los dedos.' },
    ],
  },
  {
    name: 'Aceites para barba',
    summary: 'Suavidad y cuidado',
    image: '/ritual/aceite.jpg',
    products: [
      { name: 'Aceite ligero', fit: 'Para suavizar la barba sin dejar un acabado pesado.', tip: 'Empieza con unas gotas, repártelas desde la piel hasta las puntas y termina con un peine.' },
    ],
  },
  {
    name: 'Cuidado capilar',
    summary: 'Rutina de lavado y acondicionamiento',
    products: [
      { name: 'Champú', fit: 'Para retirar residuos de peinado y limpiar el cuero cabelludo.', tip: 'Masajea suavemente con las yemas de los dedos y enjuaga bien.' },
      { name: 'Acondicionador', fit: 'Para desenredar y suavizar el cabello, sobre todo si es medio o largo.', tip: 'Distribúyelo de medios a puntas y sigue las indicaciones de enjuague del producto.' },
    ],
  },
];

export function Ritual({ onReserve }: { onReserve: () => void }) {
  return (
    <section id="ritual" className="light ritual" aria-labelledby="ritual-title">
      <div className="eyebrow">04 / EL RITUAL</div>
      <h2 id="ritual-title">CUIDA<br/>EL <em>DETALLE.</em></h2>
      <p>Explora qué usar y cómo aplicarlo para mantener tu estilo en casa.</p>
      <div className="ritual-list">
        {categories.map(category => (
          <details key={category.name} className="ritual-category">
            <summary>
              <span className="ritual-category-label">
                <strong>{category.name}</strong>
                <span>{category.summary}</span>
              </span>
              <span className="ritual-expand"><Plus size={18} aria-hidden="true"/></span>
            </summary>
            <div className="ritual-detail">
              {category.image && <img src={category.image} alt="" loading="lazy" decoding="async"/>}
              <ul className="ritual-products">
                {category.products.map(product => (
                  <li key={product.name}>
                    <h3>{product.name}</h3>
                    <p>{product.fit}</p>
                    <p><strong>Cómo usarlo.</strong> {product.tip}</p>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        ))}
      </div>
      <button className="gold ritual-reserve" type="button" onClick={onReserve}>
        Consúltalo en tu próxima cita <ArrowUpRight size={19} aria-hidden="true"/>
      </button>
    </section>
  );
}
