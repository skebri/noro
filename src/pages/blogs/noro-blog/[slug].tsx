import {useEffect, useState} from 'react';
import {useRouter} from 'next/router';
import Head from 'next/head';
import Link from 'next/link';
import NoroLayout from '@/components/noro/NoroLayout';
import {getPost, formatDate} from '@/lib/blog';
import {shopBlog} from '@/lib/crmPublic';
import {sanitizeCmsHtml} from '@/lib/sanitize';
import SeoHead, {canonicalUrl} from '@/components/shop/SeoHead';

export default function BlogArticle() {
	const {slug} = useRouter().query;
	const s = String(slug || '');
	const fallback = getPost(s);
	const [post, setPost] = useState<any>(null);
	const [fetched, setFetched] = useState<'pending' | 'live' | 'failed'>('pending');

	useEffect(() => {
		if (!s) return;
		let on = true;
		setPost(null);
		setFetched('pending');
		shopBlog({handle: s}).then(d => {if (on) setFetched(d?.post ? 'live' : 'failed'); if (on && d?.post) setPost(d.post);}).catch(() => {if (on) setFetched('failed');});
		return () => {on = false;};
	}, [s]);

	const title = post?.title || fallback?.title || 'Članak';
	const date = post ? formatDate(post.published_at) : fallback?.date || '';
	// This article body is fetched in the browser, so it is sanitized here rather
	// than in a data loader. Sanitizing at the derivation point means the raw
	// string is never what reaches dangerouslySetInnerHTML below.
	const body = sanitizeCmsHtml(post?.body_html) || null;

	return (
		<NoroLayout>
			<Head>
				<title>{`${title} – Noro Srbija`}</title>
				{(post?.seo_desc || fallback?.excerpt) && <meta name="description" content={post?.seo_desc || fallback?.excerpt} key="description" />}
			</Head>
			<SeoHead
				path={`/blogs/noro-blog/${s}`}
				title={title}
				description={post?.seo_desc || fallback?.excerpt || ''}
				image={post?.image_url || null}
				type="article"
				jsonLd={s ? {'@context': 'https://schema.org', '@type': 'BlogPosting', headline: title, datePublished: post?.published_at || undefined, author: {'@type': 'Organization', name: 'Noro'}, publisher: {'@type': 'Organization', name: 'Noro Srbija'}, mainEntityOfPage: canonicalUrl(`/blogs/noro-blog/${s}`), image: post?.image_url || undefined} : undefined}
			/>
			<article className="art">
				<Link href="/blogs/noro-blog" className="art-back">← Nazad na blog</Link>
				<h1 className="art-h">{title}</h1>
				<div className="art-meta">{fallback?.author ? `${fallback.author} • ` : ''}{date}</div>
				{post?.image_url ? <div className="art-hero has-img"><img src={post.image_url} alt={title} /></div> : <div className="art-hero"><span>Naslovna slika članka</span></div>}
				<div className="art-body">
					{body ? (
						<div className="art-cms" dangerouslySetInnerHTML={{__html: body}} />
					) : (
						<>
							{fallback?.excerpt && <p className="art-lead">{fallback.excerpt}</p>}
							{fetched === 'failed'
								? <p className="art-ph">Ceo članak trenutno nije dostupan. Pokušaj ponovo za koji minut ili nas kontaktiraj na podrska@noro.rs.</p>
								: <p className="art-ph" aria-busy="true">Učitavanje članka…</p>}
						</>
					)}
				</div>
				<div className="art-cta">
					<b>Mala pomoć za lakše disanje</b>
					<p>Isprobaj jednostavno rešenje koje pomaže da vazduh lakše prolazi kroz nos.</p>
					<Link href="/collections/shop/products/noro-trakice-za-disanje" className="art-cta-btn">Pogledaj Noro Trakice</Link>
				</div>
				<style jsx>{`
					.art{max-width:720px;margin:0 auto;padding:40px 24px 70px;color:#121212}
					.art :global(.art-back){color:#7F3F98;font-weight:600;font-size:.9rem}
					.art-h{font-size:2.2rem;font-weight:800;margin:18px 0 8px;line-height:1.15}
					.art-meta{color:#888;font-size:.9rem;margin-bottom:22px}
					.art-hero{aspect-ratio:16/9;background:repeating-linear-gradient(45deg,#eef0f3,#eef0f3 14px,#e4e7ec 14px,#e4e7ec 28px);border-radius:16px;display:flex;align-items:center;justify-content:center;color:#8a93a3;font-weight:700;margin-bottom:28px;overflow:hidden}
					.art-hero.has-img img{width:100%;height:100%;object-fit:cover;display:block}
					.art-body :global(p){line-height:1.7;color:#333;margin:0 0 16px}
					.art-lead{font-size:1.1rem;font-weight:600;color:#222}
					.art-ph{color:#9aa0a8;font-style:italic}
					.art-cms :global(h1){display:none}
					.art-cms :global(h2){font-size:1.4rem;font-weight:800;margin:26px 0 10px;color:#121212}
					.art-cms :global(h3){font-size:1.15rem;font-weight:800;margin:20px 0 8px;color:#121212}
					.art-cms :global(ul),.art-cms :global(ol){color:#333;line-height:1.7;margin:0 0 16px;padding-left:22px}
					.art-cta{background:#eef4ff;border-radius:16px;padding:26px;text-align:center;margin-top:30px}
					.art-cta b{font-size:1.2rem}.art-cta p{color:#444;margin:8px 0 16px}
					.art-cta :global(.art-cta-btn){display:inline-block;background:#7F3F98;color:#fff;font-weight:800;padding:14px 26px;border-radius:40px}
					@media(max-width:900px){.art-h{font-size:1.7rem}}
				`}</style>
			</article>
		</NoroLayout>
	);
}
