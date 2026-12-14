import React, { useCallback, useEffect, useRef, useState } from 'react';
import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import JourneyCanvas from './JourneyCanvas';
import { createPotalaControls, POTALA_VIEW_LABELS } from './PotalaExperience';
import { CHAPTERS, chapterAt, nalandaBeatAt, JOURNEY_SCROLL_SCALE, storyProgressForScroll, scrollProgressForStory } from './journeyConfig';

gsap.registerPlugin(ScrollTrigger);

const NALANDA_STORY = {
  introduction: {
    kicker: 'A first light',
    title: 'Begin at the still point.',
    body: 'Move closer to the symbol at the heart of the figure. Its light opens the first chapter of this journey.',
  },
  establish: {
    kicker: 'Nalanda Mahavihara · Bihar · from the 5th century CE',
    title: 'A learning landscape.',
    body: 'An interpretive 3D study of Nalanda at its height: a place made for study, debate, and daily life.',
  },
  campus: {
    kicker: 'Courtyards · monasteries · thresholds',
    title: 'A campus made for inquiry.',
    body: 'The approach unfolds in sequence: arrive, cross a threshold, gather in a court, then move between rooms for teaching and reflection.',
  },
  community: {
    kicker: 'A residential community',
    title: 'Learning was lived here.',
    body: 'Nalanda was more than a destination. Teachers and students shared a disciplined rhythm of conversation, study, translation, and care.',
    facts: ['Teachers and students', 'Study, debate, translation', 'Residential monasteries'],
  },
  disciplines: {
    kicker: 'Fields of study',
    title: 'Disciplines in conversation.',
    body: 'Buddhist philosophy, logic, grammar, medicine, mathematics, and astronomy are among the fields associated with Nalanda in historical accounts.',
    facts: ['Buddhist philosophy', 'Logic and grammar', 'Medicine, mathematics, astronomy'],
  },
  exchange: {
    kicker: 'Teachers and travellers across Asia',
    title: 'A meeting place for ideas.',
    body: 'Accounts of Xuanzang and Yijing, alongside figures such as Śīlabhadra and Dharmakīrti, point to Nalanda’s long reach through teaching and exchange.',
    facts: ['Xuanzang and Yijing', 'Śīlabhadra and Dharmakīrti', 'Travellers, teachers, and texts'],
  },
  departure: {
    kicker: 'Texts · languages · memory',
    title: 'Learning travels.',
    body: 'Knowledge moved beyond these walls through people, languages, manuscripts, and the routes that connect this chapter to the Himalayas.',
  },
};

function App() {
  const storyRef = useRef(null); const archiveRef = useRef(null); const worldRef = useRef({ progress: 0 }); const lenisRef = useRef(null); const audioRef = useRef(null);
  // A pending seek survives StrictMode's setup/cleanup replay. Null means the
  // current chapter can be captured again when returning from static viewing.
  const pendingChapterRef = useRef(window.location.hash.slice(1));
  const [active, setActive] = useState('nalanda'); const [nalandaBeat, setNalandaBeat] = useState('establish'); const [atlasSettled, setAtlasSettled] = useState(false); const [himalayaSettled, setHimalayaSettled] = useState(false); const [sound, setSound] = useState(false); const [webglFailed, setWebglFailed] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [manualStatic, setManualStatic] = useState(false);
  const reduceMotion = prefersReducedMotion || manualStatic;
  const [palaceApproach, setPalaceApproach] = useState(false);
  const [palaceVisible, setPalaceVisible] = useState(false);
  const [potalaState, setPotalaState] = useState({status: 'idle', progress: null, phase: 'idle'});
  const [inspecting, setInspecting] = useState(false);
  const [toolbarExpanded, setToolbarExpanded] = useState(false);
  const [potalaView, setPotalaView] = useState('palace');
  const potalaControlsRef = useRef(createPotalaControls());
  const handleWebglFailure = useCallback(() => setWebglFailed(true), []);
  const handlePotalaState = useCallback((snapshot) => {
    setPotalaState(snapshot);
    if (snapshot.status !== 'ready') setPalaceVisible(false);
  }, []);
  const handlePotalaVisible = useCallback((visible) => setPalaceVisible(visible), []);

  useEffect(() => { if (inspecting) setToolbarExpanded(false); }, [inspecting]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setPrefersReducedMotion(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    const enabled = inspecting && palaceVisible && active === 'potala' && !reduceMotion && !webglFailed && potalaState.status === 'ready';
    potalaControlsRef.current.enabled = enabled;
    if (enabled) lenisRef.current?.stop(); else lenisRef.current?.start();
    const escape = (event) => { if (event.key === 'Escape') setInspecting(false); };
    if (enabled) window.addEventListener('keydown', escape);
    if (inspecting && !enabled) setInspecting(false);
    return () => { window.removeEventListener('keydown', escape); lenisRef.current?.start(); };
  }, [inspecting, palaceVisible, active, reduceMotion, webglFailed, potalaState.status]);

  const moveFocus = (id, instant = false) => {
    window.setTimeout(() => document.getElementById(`${id}-heading`)?.focus({ preventScroll: true }), instant ? 0 : 950);
  };

  useEffect(() => {
    if (!reduceMotion) return undefined;
    const seek = () => {
      const id = window.location.hash.slice(1);
      const chapter = CHAPTERS.find((item) => item.id === id);
      const story = storyRef.current;
      if (!chapter || !story) return;
      const entry = chapter.entry ?? chapter.start;
      document.getElementById(id === 'tibet' ? 'tibet-map' : id)?.scrollIntoView({ block: 'start', behavior: 'auto' });
      pendingChapterRef.current = id;
      setActive(chapter.id); setNalandaBeat(nalandaBeatAt(entry));
    };
    const initial = requestAnimationFrame(seek);
    window.addEventListener('hashchange', seek); window.addEventListener('popstate', seek);
    return () => { cancelAnimationFrame(initial); window.removeEventListener('hashchange', seek); window.removeEventListener('popstate', seek); };
  }, [reduceMotion]);

  useEffect(() => {
    if (reduceMotion) return undefined;
    // Capture before ScrollTrigger's initial refresh can rewrite the hash. This
    // effect also restarts after still-image/reduced-motion viewing, so resume
    // the current chapter rather than the chapter from the first page load.
    const resumeChapter = pendingChapterRef.current ?? window.location.hash.slice(1);
    pendingChapterRef.current = resumeChapter;
    const lenis = new Lenis({ lerp: .075, smoothWheel: true, wheelMultiplier: .85, autoRaf: false });
    lenisRef.current = lenis; const tick = (time) => lenis.raf(time * 1000); const updateTrigger = () => ScrollTrigger.update(); gsap.ticker.add(tick); lenis.on('scroll', updateTrigger); gsap.ticker.lagSmoothing(0);
    let lastChapter = ''; let lastBeat = '';
    const syncStory = (progress) => {
      const safeProgress = Number.isFinite(progress) ? storyProgressForScroll(progress) : 0;
      worldRef.current.progress = safeProgress;
      const next = chapterAt(safeProgress);
      if (next !== lastChapter) {
        lastChapter = next; setActive(next);
        if (pendingChapterRef.current === null && window.location.hash !== `#${next}`) history.replaceState(null, '', `#${next}`);
      }
      const nextBeat = nalandaBeatAt(safeProgress);
      if (nextBeat !== lastBeat) { lastBeat = nextBeat; setNalandaBeat(nextBeat); }
      // The first few beats retain a short line of context. Once the atlas itself has
      // settled, clear the editorial overlay so the visitor can read the whole map.
      setAtlasSettled(safeProgress > .842);
      setHimalayaSettled(safeProgress > .660 && safeProgress < .80);
      setPalaceApproach(safeProgress >= .938);
    };
    const trigger = ScrollTrigger.create({
      trigger: storyRef.current, start: 'top top', end: 'bottom bottom', invalidateOnRefresh: true,
      onUpdate: (self) => syncStory(self.progress), onRefresh: (self) => syncStory(self.progress),
    });
    const seekToChapter = (id, instant = false) => {
      const chapter = CHAPTERS.find((item) => item.id === id); const story = storyRef.current;
      if (!chapter || !story) return;
      const entry = chapter.entry ?? chapter.start;
      const target = story.offsetTop + scrollProgressForStory(entry) * Math.max(1, story.offsetHeight - window.innerHeight) + 2;
      lenis.scrollTo(target, instant ? { immediate: true } : { duration: 1.15 });
      syncStory(scrollProgressForStory(entry));
    };
    const syncHashNavigation = () => {
      const id = window.location.hash.slice(1);
      if (pendingChapterRef.current !== null) pendingChapterRef.current = id;
      if (CHAPTERS.some((chapter) => chapter.id === id)) seekToChapter(id);
    };
    let initialSeekPending = true; let disposed = false; let refreshFrame = 0;
    const refresh = () => {
      cancelAnimationFrame(refreshFrame);
      // Wait until load/native scroll restoration has finished before applying
      // the chapter pose. Font readiness can resolve before the load event.
      refreshFrame = requestAnimationFrame(() => {
        if (disposed) return;
        ScrollTrigger.refresh();
        if (document.readyState !== 'complete') return;
        const id = initialSeekPending ? pendingChapterRef.current : '';
        initialSeekPending = false;
        pendingChapterRef.current = null;
        if (CHAPTERS.some((chapter) => chapter.id === id)) seekToChapter(id, true); else syncStory(trigger.progress);
      });
    };
    window.addEventListener('load', refresh); window.addEventListener('hashchange', syncHashNavigation); window.addEventListener('popstate', syncHashNavigation); document.fonts?.ready?.then(refresh); requestAnimationFrame(refresh);
    return () => { disposed = true; cancelAnimationFrame(refreshFrame); window.removeEventListener('load', refresh); window.removeEventListener('hashchange', syncHashNavigation); window.removeEventListener('popstate', syncHashNavigation); trigger.kill(); lenis.off('scroll', updateTrigger); gsap.ticker.remove(tick); lenis.destroy(); lenisRef.current = null; };
  }, [reduceMotion]);

  const goTo = (event, id) => {
    event.preventDefault();
    const chapter = CHAPTERS.find((item) => item.id === id);
    if (!chapter) return;
    const entry = chapter.entry ?? chapter.start;
    const reduce = reduceMotion;
    if (reduce || pendingChapterRef.current !== null) pendingChapterRef.current = id;
    const behavior = reduce ? 'auto' : 'smooth';
    history.pushState(null, '', `#${id}`); setActive(id); setNalandaBeat(nalandaBeatAt(entry)); setAtlasSettled(false);
    setInspecting(false); potalaControlsRef.current.enabled = false; lenisRef.current?.start();
    const story = storyRef.current; if (!story) return;
    if (reduce) { document.getElementById(id === 'tibet' ? 'tibet-map' : id)?.scrollIntoView({block: 'start', behavior: 'auto'}); moveFocus(id, true); return; }
    const target = story.offsetTop + scrollProgressForStory(entry) * Math.max(1, story.offsetHeight - window.innerHeight) + 2;
    if (lenisRef.current && !reduce) lenisRef.current.scrollTo(target, { duration: 1.2 }); else window.scrollTo({ top: target, behavior });
    moveFocus(id, reduce);
  };

  const toggleSound = async () => {
    if (!audioRef.current) return;
    if (sound) { audioRef.current.pause(); setSound(false); return; }
    try { await audioRef.current.play(); setSound(true); } catch { setSound(false); }
  };

  const nalandaCopy = NALANDA_STORY[nalandaBeat] || NALANDA_STORY.establish;
  const showNalandaHistory = ['community', 'disciplines', 'exchange', 'departure'].includes(nalandaBeat);
  const choosePotalaView = (preset) => {
    potalaControlsRef.current.preset = preset;
    potalaControlsRef.current.revision += 1;
    setPotalaView(preset); setInspecting(true);
  };
  const adjustPotala = (kind, value) => {
    if (kind === 'zoom') potalaControlsRef.current.zoom *= value;
    else potalaControlsRef.current.yaw += value;
  };
  const showPotalaUi = !reduceMotion && !webglFailed && palaceApproach;

  return <>
    <a className="skip-link" href="#archive">Skip the 3D journey</a>
    <audio ref={audioRef} src="/project-assets/audio/song-of-sadness.mp3" loop preload="none" />
    <header className={`site-header is-${active}`}>
      <a className="brand" href="#nalanda" onClick={(event) => goTo(event, 'nalanda')} aria-label="T.I.B.E.T. — return to Nalanda"><img src="/project-assets/branding/tibet-logo-320.png" alt="" width="32" height="32" /><span>T.I.B.E.T.</span></a>
      <nav className="chapter-nav" aria-label="Journey chapters">{CHAPTERS.map((chapter) => <a key={chapter.id} href={`#${chapter.id}`} onClick={(event) => goTo(event, chapter.id)} aria-current={active === chapter.id ? 'step' : undefined}><b>{chapter.number}</b><span>{chapter.name}</span></a>)}</nav>
      <button className="sound-button" type="button" aria-pressed={sound} onClick={toggleSound}><span aria-hidden="true">{sound ? 'Ⅱ' : '◖'}</span>{sound ? 'Sound on' : 'Sound off'}</button>
    </header>
    <main>
      <section className={`journey-story ${webglFailed ? 'no-webgl' : ''} ${reduceMotion ? 'is-static' : ''}`} style={{ '--journey-scroll-scale': JOURNEY_SCROLL_SCALE }} ref={storyRef} id="journey-story" aria-label="A journey from Nalanda to Tibet">
        <div className={`world-stage scene-${active} ${atlasSettled ? 'is-atlas-settled' : ''} ${himalayaSettled ? 'is-himalaya-settled' : ''}`}>
          {!webglFailed && <JourneyCanvas worldRef={worldRef} onFailure={handleWebglFailure} onPotalaState={handlePotalaState} onPotalaVisible={handlePotalaVisible} potalaControlsRef={potalaControlsRef} reduceMotion={reduceMotion} inspecting={inspecting} />}
          <div className="world-vignette" aria-hidden="true" />
          <div className="world-exposure" aria-hidden="true" />
          {active === 'nalanda' && showNalandaHistory && <aside className="nalanda-history" aria-label="Historical thread for Nalanda" key={nalandaBeat}><p>Historical thread</p><ol><li><b>5th century CE</b><span>A residential centre of learning takes shape.</span></li><li><b>7th century</b><span>Pilgrims and teachers record a far-reaching scholarly culture.</span></li><li><b>8th–12th centuries</b><span>Royal patronage sustains a major monastic institution.</span></li><li><b>Study</b><span>Philosophy, logic, language, medicine, mathematics, and astronomy.</span></li></ol></aside>}
          <div className="progress-rail" aria-hidden="true"><span>{CHAPTERS.find((chapter) => chapter.id === active)?.number}</span><i /><span>04</span></div>
          <section className={`scene-copy nalanda-story-copy nalanda-beat-${nalandaBeat} ${active === 'nalanda' ? 'is-active' : ''}`} id="nalanda" aria-labelledby="nalanda-heading"><div className="nalanda-copy-content" key={nalandaBeat}><p className="place-meta">{nalandaCopy.kicker}</p><h1 id="nalanda-heading" tabIndex="-1">{nalandaCopy.title}</h1><p>{nalandaCopy.body}</p>{nalandaCopy.facts && <ul className="nalanda-facts" aria-label="Key themes">{nalandaCopy.facts.map((fact) => <li key={fact}>{fact}</li>)}</ul>}{nalandaBeat === 'departure' && <a href="#himachal" onClick={(event) => goTo(event, 'himachal')}>Continue across the Himalayas <span>↓</span></a>}</div></section>
          <section className={`scene-copy himachal-copy ${active === 'himachal' ? 'is-active' : ''}`} id="himachal" aria-labelledby="himachal-heading"><p className="place-meta">The Himalayas · Everest</p><h2 id="himachal-heading" tabIndex="-1">The passage changes everything.</h2><p>Across a difficult landscape, teachers, translators, travellers, and texts moved through many routes.</p></section>
          <section className={`scene-copy archive-copy ${active === 'tibet' ? 'is-active' : ''}`} id="tibet-map" aria-labelledby="tibet-heading"><p className="place-meta">World · Tibet · Lhasa</p><h2 id="tibet-heading" tabIndex="-1">From a wider world to a closer reading.</h2><p>Follow the gold outline into a detailed map of Tibet. From Lhasa, the journey continues to Potala Palace.</p></section>
          <section className={`scene-copy potala-copy ${active === 'potala' ? 'is-active' : ''}`} id="potala" aria-labelledby="potala-heading"><p className="place-meta">Lhasa · Tibet</p><h2 id="potala-heading" tabIndex="-1">Potala Palace.</h2><p>A photo-informed reconstruction with an interpretive traditional neighborhood.</p>{!prefersReducedMotion && <button className="potala-static-toggle" type="button" onClick={() => setManualStatic((value) => !value)}>{manualStatic ? 'Return to 3D view' : 'View still image'}</button>}{reduceMotion && <img className="potala-static-image" src="/project-assets/images/potala-v3-exterior-overview.jpg" alt="Potala Palace above a traditional Tibetan neighborhood, with whitewashed walls, red upper halls and surrounding mountains." width="1200" height="800" />}{webglFailed && <button type="button" onClick={() => setWebglFailed(false)}>Try the 3D journey again</button>}</section>
          {showPotalaUi && potalaState.status !== 'ready' && <aside className={`potala-load-card ${potalaState.status === 'error' ? 'has-error' : ''}`} aria-label="Potala Palace loading"><img src="/project-assets/images/potala-v3-exterior-overview.jpg" alt="Preview of Potala Palace and the surrounding traditional neighborhood" width="1200" height="800" /><div><p role="status">{potalaState.status === 'error' ? 'The 3D palace could not be loaded. The preview is still available.' : potalaState.phase === 'decode' ? 'Preparing the palace geometry and materials…' : 'Loading Potala Palace…'}</p>{potalaState.status === 'loading' && <progress aria-label="Palace download progress" max="1" value={potalaState.progress ?? undefined} />}{potalaState.status === 'error' && <button type="button" onClick={() => { potalaControlsRef.current.retry += 1; }}>Retry 3D palace</button>}</div></aside>}
          {showPotalaUi && palaceVisible && active === 'potala' && potalaState.status === 'ready' && <aside className={`potala-toolbar ${inspecting ? 'is-inspecting' : ''} ${inspecting && !toolbarExpanded ? 'is-collapsed' : ''}`} aria-label="Explore Potala Palace" data-lenis-prevent>
            <div className="potala-toolbar-main">
              <button type="button" aria-pressed={inspecting} onClick={() => setInspecting((value) => !value)}>{inspecting ? 'Return to journey' : 'Inspect palace'}</button>
              {inspecting && <button type="button" aria-expanded={toolbarExpanded} aria-controls="potala-inspection-controls" onClick={() => setToolbarExpanded(value => !value)}>{toolbarExpanded ? 'Hide controls' : 'Show controls'}</button>}
              {(!inspecting || toolbarExpanded) && <span>{inspecting ? 'Drag to orbit · pinch to zoom · Esc to leave' : 'Pause here, or inspect the palace and neighborhood.'}</span>}
            </div>
            {inspecting && <div id="potala-inspection-controls" hidden={!toolbarExpanded}>
              <div className="potala-view-buttons" role="group" aria-label="Camera views">{Object.entries(POTALA_VIEW_LABELS).map(([key,label]) => <button key={key} type="button" aria-pressed={potalaView === key} onClick={() => choosePotalaView(key)}>{label}</button>)}</div>
              <div className="potala-view-buttons" role="group" aria-label="Camera movement"><button type="button" aria-label="Rotate view left" onClick={() => adjustPotala('yaw', .25)}>←</button><button type="button" aria-label="Rotate view right" onClick={() => adjustPotala('yaw', -.25)}>→</button><button type="button" aria-label="Zoom in" onClick={() => adjustPotala('zoom', .8)}>＋</button><button type="button" aria-label="Zoom out" onClick={() => adjustPotala('zoom', 1.25)}>−</button><button type="button" onClick={() => choosePotalaView(potalaView)}>Reset view</button></div>
            </div>}
          </aside>}
          <p className="scroll-cue" aria-hidden="true">Scroll to travel <span>↓</span></p>
        </div>
      </section>

      <section className="archive-section" id="archive" ref={archiveRef} aria-labelledby="archive-content-heading">
        <div className="archive-intro"><p className="place-meta">Tibet: preservation, exile &amp; living culture</p><h2 id="archive-content-heading" tabIndex="-1">What survives is carried forward.</h2><p>In March 1959, tensions in Lhasa escalated after an invitation for the Dalai Lama to attend a performance at a Chinese Army Camp. On 10 March, crowds gathered at Norbulingka. On 17 March, he left Lhasa at night; on 31 March, he crossed into India. The events became a defining moment in modern Tibetan history and communities in exile.</p></div>
        <div className="continuity"><p className="place-meta">Present-day work</p><h2>Continue with the work.</h2><p>Listening, film, and learning are waypoints in an ongoing practice of preservation.</p><div className="project-route"><article><span>01</span><p>Listening</p><h3>Bodhicaryāvatāra<br />selected chapters</h3><small>In development</small></article><article className="film-waypoint"><img src="/project-assets/images/path-of-lama-poster-900.png" width="637" height="900" alt="The Path of Lama film project poster" loading="lazy" decoding="async" /><div><span>02</span><p>Film</p><h3>The Path of Lama</h3><small>Project preview</small></div></article><article><span>03</span><p>Learning</p><h3>Cultural learning worlds</h3><small>In development</small></article></div></div>
      </section>
      <footer className="site-footer"><p>T.I.B.E.T. · Technological Initiative for Buddhist Education &amp; Tradition</p><p>A Techeot Sanaatan Foundation initiative, with Techeot Solutions LLP.</p><div><a href="https://whc.unesco.org/en/list/1502" target="_blank" rel="noreferrer">Nalanda source</a><a href="https://www.metmuseum.org/exhibitions/listings/2014/tibet-and-india" target="_blank" rel="noreferrer">India–Tibet source</a><a href="https://whc.unesco.org/en/list/707/" target="_blank" rel="noreferrer">Potala source</a><a href="https://www.dalailama.com/the-dalai-lama/events-and-awards/chronology-of-events" target="_blank" rel="noreferrer">1959 chronology</a><a href="https://sketchfab.com/3d-models/everest-d525a7378b9c4965ba8017e185591105" target="_blank" rel="noreferrer">Everest model · X&amp;Y&amp;Z · CC BY 4.0</a></div></footer>
    </main>
  </>;
}

export default App;
