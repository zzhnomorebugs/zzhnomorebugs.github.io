(() => {
  'use strict';

  const directory = document.querySelector('[data-research-index]');
  const toolbar = directory?.querySelector('.research-directory__toolbar');
  if (!toolbar) return;

  const projects = Array.from(directory.querySelectorAll('[data-project-topic]'));
  const buttons = Array.from(toolbar.querySelectorAll('button[data-topic]'));
  const counter = toolbar.querySelector('[data-project-count]');
  const destinations = [
    directory.querySelector('[data-research-timeline]'),
    ...document.querySelectorAll('.masthead a[hreflang]')
  ];

  // Only offer topics that have a public walkthrough in this language.
  buttons.forEach(button => {
    const { topic } = button.dataset;
    button.hidden = topic !== 'all' && !projects.some(project => project.dataset.projectTopic === topic);
    button.addEventListener('click', () => filter(topic, true));
  });

  function topicURL(url, topic) {
    if (topic === 'all') url.searchParams.delete('topic');
    else url.searchParams.set('topic', topic);
    return url;
  }

  function filter(requested, updateURL) {
    const topic = buttons.some(button => !button.hidden && button.dataset.topic === requested) ? requested : 'all';
    buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.topic === topic)));
    projects.forEach(project => {
      project.hidden = topic !== 'all' && project.dataset.projectTopic !== topic;
    });
    counter.textContent = projects.filter(project => !project.hidden).length;
    destinations.forEach(link => {
      link.href = topicURL(new URL(link.href), topic).href;
    });
    if (updateURL) {
      const url = topicURL(new URL(location.href), topic);
      url.hash = '';
      history.replaceState(history.state, '', url);
    }
  }

  const readTopic = () => filter(new URLSearchParams(location.search).get('topic'), false);
  readTopic();
  toolbar.hidden = false;
  window.addEventListener('popstate', readTopic);
})();
