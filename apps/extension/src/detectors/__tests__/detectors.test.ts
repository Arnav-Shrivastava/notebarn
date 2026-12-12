// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { parseAuthorString, parseMultipleAuthors } from '../author';
import { detectPageMetadata } from '../index';

describe('Author Parsing', () => {
  it('parses "Last, First" correctly', () => {
    const creator = parseAuthorString('Turing, Alan M.');
    expect(creator.lastName).toBe('Turing');
    expect(creator.firstName).toBe('Alan M.');
    expect(creator.name).toBe('Alan M. Turing');
    expect(creator.role).toBe('author');
  });

  it('parses "First Last" correctly', () => {
    const creator = parseAuthorString('Claude E. Shannon');
    expect(creator.lastName).toBe('Shannon');
    expect(creator.firstName).toBe('Claude E.');
    expect(creator.name).toBe('Claude E. Shannon');
  });

  it('handles single-word names / organizations', () => {
    const creator = parseAuthorString('Aristotle');
    expect(creator.lastName).toBe('Aristotle');
    expect(creator.firstName).toBeUndefined();
  });

  it('splits multiple authors by semicolon or "and"', () => {
    const authors = parseMultipleAuthors('Watson, James; Crick, Francis');
    expect(authors).toHaveLength(2);
    expect(authors[0]?.lastName).toBe('Watson');
    expect(authors[1]?.lastName).toBe('Crick');

    const andAuthors = parseMultipleAuthors('Alice Smith and Bob Jones');
    expect(andAuthors).toHaveLength(2);
    expect(andAuthors[0]?.lastName).toBe('Smith');
    expect(andAuthors[1]?.lastName).toBe('Jones');
  });
});

describe('Scholarly Page Detection', () => {
  it('detects Highwire citation meta tags on journal pages', () => {
    const parser = new DOMParser();
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta name="citation_title" content="Attention Is All You Need">
          <meta name="citation_author" content="Vaswani, Ashish">
          <meta name="citation_author" content="Shazeer, Noam">
          <meta name="citation_journal_title" content="Advances in Neural Information Processing Systems">
          <meta name="citation_publication_date" content="2017/12/06">
          <meta name="citation_volume" content="30">
          <meta name="citation_firstpage" content="5998">
          <meta name="citation_lastpage" content="6008">
          <meta name="citation_doi" content="10.5555/3295222.3295349">
          <meta name="citation_pdf_url" content="https://proceedings.neurips.cc/paper/2017/file/3f5ee243547dee91fbd053c1c4a845aa-Paper.pdf">
        </head>
        <body>
          <h1>Attention Is All You Need</h1>
        </body>
      </html>
    `;
    const doc = parser.parseFromString(html, 'text/html');
    const result = detectPageMetadata(
      doc,
      'https://proceedings.neurips.cc/paper/2017/hash/3f5ee243547dee91fbd053c1c4a845aa-Abstract.html',
    );

    expect(result.detectorName).toBe('highwire');
    expect(result.itemType).toBe('journalArticle');
    expect(result.title).toBe('Attention Is All You Need');
    expect(result.creators).toHaveLength(2);
    expect(result.creators[0]?.lastName).toBe('Vaswani');
    expect(result.creators[1]?.lastName).toBe('Shazeer');
    expect(result.publicationTitle).toBe('Advances in Neural Information Processing Systems');
    expect(result.year).toBe(2017);
    expect(result.volume).toBe('30');
    expect(result.pages).toBe('5998-6008');
    expect(result.doi).toBe('10.5555/3295222.3295349');
    expect(result.pdfUrl).toContain('.pdf');
    expect(result.confidence).toBe('high');
  });

  it('detects arXiv preprints and extracts arXiv ID and PDF URL', () => {
    const parser = new DOMParser();
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>[2301.07041] Scaling Laws for Generative Mixed-Modal Language Models</title>
        </head>
        <body>
          <h1 class="title mathjax"><span class="descriptor">Title:</span>Scaling Laws for Generative Mixed-Modal Language Models</h1>
          <div class="authors"><span class="descriptor">Authors:</span><a href="#">Armen Aghajanyan</a>, <a href="#">Bernie Huang</a></div>
          <blockquote class="abstract mathjax"><span class="descriptor">Abstract:</span>We investigate scaling laws for multimodal language models...</blockquote>
          <div class="dateline">[Submitted on 17 Jan 2023]</div>
          <td class="tablecell arxivid"><a href="https://doi.org/10.48550/arXiv.2301.07041">doi:10.48550/arXiv.2301.07041</a></td>
        </body>
      </html>
    `;
    const doc = parser.parseFromString(html, 'text/html');
    const result = detectPageMetadata(doc, 'https://arxiv.org/abs/2301.07041');

    expect(result.detectorName).toBe('arxiv');
    expect(result.itemType).toBe('preprint');
    expect(result.title).toBe('Scaling Laws for Generative Mixed-Modal Language Models');
    expect(result.arxivId).toBe('2301.07041');
    expect(result.creators).toHaveLength(2);
    expect(result.creators[0]?.name).toBe('Armen Aghajanyan');
    expect(result.abstractText).toContain('We investigate scaling laws');
    expect(result.year).toBe(2023);
    expect(result.pdfUrl).toBe('https://arxiv.org/pdf/2301.07041.pdf');
    expect(result.doi).toBe('10.48550/arXiv.2301.07041');
  });

  it('detects PubMed articles and extracts PMID, DOI, and journal details', () => {
    const parser = new DOMParser();
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>CRISPR-Cas9 structures and mechanisms - PubMed</title>
        </head>
        <body>
          <h1 class="heading-title">CRISPR-Cas9 structures and mechanisms</h1>
          <div class="authors-list">
            <span class="authors-list-item"><a class="full-name" href="#">Jennifer A Doudna</a></span>
            <span class="authors-list-item"><a class="full-name" href="#">Emmanuelle Charpentier</a></span>
          </div>
          <button id="full-view-journal-trigger">Nature Reviews Microbiology</button>
          <span class="cit">2020 Jan;18(1):12-24.</span>
          <span class="citation-doi">doi: 10.1038/s41579-019-0268-8.</span>
          <div class="abstract-content">CRISPR-Cas systems provide adaptive immunity in bacteria...</div>
        </body>
      </html>
    `;
    const doc = parser.parseFromString(html, 'text/html');
    const result = detectPageMetadata(doc, 'https://pubmed.ncbi.nlm.nih.gov/31586932/');

    expect(result.detectorName).toBe('pubmed');
    expect(result.itemType).toBe('journalArticle');
    expect(result.title).toBe('CRISPR-Cas9 structures and mechanisms');
    expect(result.pmid).toBe('31586932');
    expect(result.doi).toBe('10.1038/s41579-019-0268-8');
    expect(result.publicationTitle).toBe('Nature Reviews Microbiology');
    expect(result.creators).toHaveLength(2);
    expect(result.year).toBe(2020);
    expect(result.abstractText).toContain('CRISPR-Cas systems provide');
  });

  it('detects news articles and generic web pages using OpenGraph and meta tags', () => {
    const parser = new DOMParser();
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Astronomers Detect Most Distant Galaxy Cluster - The New York Times</title>
          <meta property="og:title" content="Astronomers Detect Most Distant Galaxy Cluster">
          <meta property="og:description" content="The cluster of galaxies existed just 800 million years after the Big Bang.">
          <meta property="og:site_name" content="The New York Times">
          <meta property="og:type" content="article">
          <meta property="article:author" content="Carl Sagan">
          <meta property="article:published_time" content="2024-05-12T14:30:00Z">
        </head>
        <body>
          <h1>Astronomers Detect Most Distant Galaxy Cluster</h1>
        </body>
      </html>
    `;
    const doc = parser.parseFromString(html, 'text/html');
    const result = detectPageMetadata(
      doc,
      'https://www.nytimes.com/2024/05/12/science/distant-galaxy-cluster.html',
    );

    expect(result.detectorName).toBe('generic');
    expect(result.itemType).toBe('newspaperArticle');
    expect(result.title).toBe('Astronomers Detect Most Distant Galaxy Cluster');
    expect(result.publicationTitle).toBe('The New York Times');
    expect(result.abstractText).toContain('800 million years after the Big Bang');
    expect(result.creators).toHaveLength(1);
    expect(result.creators[0]?.name).toBe('Carl Sagan');
    expect(result.year).toBe(2024);
  });
});
