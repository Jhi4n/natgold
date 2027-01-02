import { useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, Check, Heart } from 'lucide-react';
import { styles } from './data';
import { staticRoutes } from './routes';

const photos: Record<string, string> = {
  Fade: '/services/fade.jpg',
  Taper: '/services/taper.jpg',
  Texturizados: '/services/corte-y-barba.jpg',
  Clásicos: '/styles/clasicos.jpg',
  Largo: '/styles/largo.jpg',
};

const questions = [
  { key: 'hair', title: '¿Cómo es tu cabello?', options: ['Liso', 'Ondulado', 'Rizado', 'Afro'] },
  { key: 'length', title: '¿Qué longitud prefieres?', options: ['Corto', 'Medio', 'Largo'] },
  { key: 'vibe', title: '¿Qué estética buscas?', options: ['Moderno', 'Clásico', 'Atrevido', 'Natural'] },
  { key: 'care', title: '¿Cuánto mantenimiento prefieres?', options: ['Bajo', 'Medio'] },
] as const;

type Props = { favorites: string[]; onToggle: (name: string) => void };

export function StyleFinder({ favorites, onToggle }: Props) {
  const [category, setCategory] = useState('Todos');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const shown = styles.filter(style => onlyFavorites
    ? favorites.includes(style.name)
    : category === 'Todos' || style.category === category);

  function selectFilter(nextCategory: string, saved = false) {
    setCategory(nextCategory);
    setOnlyFavorites(saved);
    if (rail.current) rail.current.scrollLeft = 0;
  }

  return (
    <section id="estilos" className="light style-finder">
      <div id="servicios" className="reveal style-section-heading">
        <div className="eyebrow">NATGOLD / TU IDENTIDAD</div>
        <h2>NO ES SOLO<br/>UN <em>CORTE.</em></h2>
        <p>Explora estilos, guarda tus favoritos y encuentra el corte que va contigo.</p>
        <div className="style-section-links"><a className="advisor-link" href="#asesor">Ayúdame a elegir <ArrowDown size={16}/></a><a className="advisor-link" href={staticRoutes.services}>Ver todos los servicios <ArrowRight size={16}/></a></div>
      </div>
      <div className="style-section-layout"><div className="style-catalog-area">
      <div className="chips style-filters" role="group" aria-label="Filtrar estilos">
        {['Todos', ...Object.keys(photos)].map(filter => (
          <button key={filter} aria-pressed={!onlyFavorites && category === filter}
            onClick={() => selectFilter(filter)}>{filter}</button>
        ))}
        <button aria-pressed={onlyFavorites} onClick={() => selectFilter(category, !onlyFavorites)}>
          <Heart size={16} aria-hidden="true"/> Favoritos ({favorites.length})
        </button>
      </div>
      <p className="style-count" role="status">
        {shown.length} {shown.length === 1 ? 'estilo' : 'estilos'}
      </p>
      {shown.length > 0 ? (
        <div className="rail style-rail" ref={rail} tabIndex={0} role="region" aria-label="Catálogo de estilos">
          {shown.map(style => {
            const saved = favorites.includes(style.name);
            return (
              <article className="style-card" key={style.name}>
                <div className="style-media">
                  <img src={photos[style.category]} alt="" loading="lazy" decoding="async"/>
                  <small>Referencia · {style.category}</small>
                </div>
                <div className="style-card-copy">
                  <h3>{style.name}</h3>
                  <p>{style.length} · {style.vibe}<br/>Mantenimiento {style.care.toLowerCase()}</p>
                  <button className="outline" aria-pressed={saved} aria-label={`Guardar ${style.name} en favoritos`}
                    onClick={() => onToggle(style.name)}>
                    <Heart size={17} fill={saved ? 'currentColor' : 'none'}/> {saved ? 'Guardado' : 'Guardar'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : <p>Guarda un estilo del catálogo para verlo aquí.</p>}
      </div>
      <StyleAdvisor favorites={favorites} onToggle={onToggle}/>
      </div>
    </section>
  );
}

function StyleAdvisor({ favorites, onToggle }: Props) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({ hair: '', length: '', vibe: '', care: '' });
  const heading = useRef<HTMLHeadingElement>(null);
  const question = questions.at(step);

  function goTo(next: number) {
    setStep(next);
    heading.current?.focus();
  }

  function score(style: typeof styles[number]) {
    return Number(style.length === answers.length) * 3
      + Number(style.vibe === answers.vibe) * 2
      + Number(style.care === answers.care);
  }

  return (
    <div id="asesor" className="advisor style-advisor" data-phase={question ? 'questions' : 'results'}
      role="region" aria-labelledby="asesor-titulo" tabIndex={-1}>
      <h3 id="asesor-titulo">Encuentra tu estilo</h3>
      <p>Responde cuatro preguntas para ver cortes que van contigo.</p>
      <div className="advisor-steps" aria-hidden="true">
        {questions.map(({ key }, index) => <span key={key} className={index <= step ? 'done' : ''}/>)}
      </div>
      <h4 ref={heading} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {question ? <><small>Paso {step + 1} de {questions.length}</small>{question.title}</> : 'Tus estilos recomendados'}
      </h4>
      {question ? <div key={question.key} className="advisor-options" role="group" aria-label={question.title}>
        {question.options.map(option => (
          <button key={option} aria-pressed={answers[question.key] === option}
            onClick={() => setAnswers(previous => ({ ...previous, [question.key]: option }))}>
            {option}{answers[question.key] === option && <Check size={17} aria-hidden="true"/>}
          </button>
        ))}
      </div> : (
        <div className="advisor-results">
          {[...styles].sort((a, b) => score(b) - score(a)).slice(0, 3).map(style => {
            const saved = favorites.includes(style.name);
            return (
              <button key={style.name} className="outline" aria-pressed={saved}
                aria-label={`Guardar ${style.name} en favoritos`} onClick={() => onToggle(style.name)}>
                <span>{style.name}<small>{style.length} · {style.vibe} · Mantenimiento {style.care.toLowerCase()}</small></span>
                <Heart size={18} fill={saved ? 'currentColor' : 'none'}/>
              </button>
            );
          })}
          <small>Las sugerencias se basan en longitud, estética y mantenimiento. Comenta con tu barbero cómo adaptar el corte a tu cabello {answers.hair.toLowerCase()}.</small>
        </div>
      )}
      <div className="advisor-actions">
        <button className="outline" disabled={step === 0} onClick={() => goTo(step - 1)}><ArrowLeft size={16}/> Atrás</button>
        {question && <button className="gold" disabled={!answers[question.key]} onClick={() => goTo(step + 1)}>
          {step === questions.length - 1 ? 'Ver recomendaciones' : 'Siguiente'} <ArrowRight size={17}/>
        </button>}
      </div>
    </div>
  );
}
