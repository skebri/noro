import {useEffect, useState} from 'react';
import Head from 'next/head';
import Link from 'next/link';
import NoroLayout from '@/components/noro/NoroLayout';
import {BLOG_POSTS, formatDate} from '@/lib/blog';
import {shopBlog} from '@/lib/crmPublic';
import SeoHead from '@/components/shop/SeoHead';

export default function BlogIndex() {
	// CRM CMS is the source of truth; static list is the offline fallback.
	const [posts, setPosts] = useState(BLOG_POSTS.map(p => ({...p, image: null as string | null})));
	useEffect(() => {
		let on = true;
		shopBlog().then(d => {
			if (!on || !d?.posts?.length) return;
			setPosts(d.posts.map((p: any) => {
				const fallback = BLOG_POSTS.find(b => b.slug === p.handle);
				return {slug: p.handle, title: p.title, date: formatDate(p.published_at) || fallback?.date || '', excerpt: p.excerpt || fallback?.excerpt || '', image: p.image_url || null};
			}));
		}).catch(() => {});
		return () => {on = false;};
	}, []);

	return (
		<NoroLayout>
			<Head>
				<title>NORO - BLOG – Noro Srbija</title>
				<meta name="description" content="Noro blog: saveti o disanju, snu i fokusu, i kako Noro proizvodi pomažu." key="description" />
			</Head>
			<SeoHead path="/blogs/noro-blog" title="NORO - BLOG" description="Noro blog: saveti o disanju, snu i fokusu, i kako Noro proizvodi pomažu." />
			<div className="blog">
				<h1 className="blog-h">NORO - BLOG</h1>
				<div className="blog-list">
					{posts.map(p => (
						<Link href={`/blogs/noro-blog/${p.slug}`} className="card" key={p.slug}>
							<div className="card-img">{p.image ? <img src={p.image} alt={p.title} /> : <span>Slika članka</span>}</div>
							<div className="card-body">
								<h2>{p.title}</h2>
								<div className="card-date">{p.date}</div>
								<p>{p.excerpt} <span className="card-more">Pročitaj više…</span></p>
							</div>
						</Link>
					))}
				</div>
				<style jsx>{`
					.blog{max-width:900px;margin:0 auto;padding:54px 24px 70px}
					.blog-h{text-align:center;font-size:2.6rem;font-weight:800;margin:0 0 36px;color:#121212}
					.blog-list{display:flex;flex-direction:column;gap:34px}
					.blog-list :global(.card){display:block;color:inherit}
					.card-img{aspect-ratio:16/8;background:repeating-linear-gradient(45deg,#eef0f3,#eef0f3 14px,#e4e7ec 14px,#e4e7ec 28px);border-radius:14px;display:flex;align-items:center;justify-content:center;color:#8a93a3;font-weight:700;margin-bottom:16px;overflow:hidden}
					.card-img img{width:100%;height:100%;object-fit:cover;display:block}
					.card-body h2{font-size:1.5rem;font-weight:800;margin:0 0 6px;color:#121212}
					.card-date{color:#888;font-size:.85rem;margin-bottom:10px}
					.card-body p{color:#333;line-height:1.6;margin:0}
					.card-more{color:#7F3F98;font-weight:700;text-decoration:underline}
					@media(max-width:900px){.blog-h{font-size:2rem}.card-body h2{font-size:1.25rem}}
				`}</style>
			</div>
		</NoroLayout>
	);
}
