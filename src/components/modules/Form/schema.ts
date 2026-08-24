import {z} from 'zod';

export const formSchema = z.object({
	fullName: z.string().min(3, {message: 'Unesi ime i prezime'}),
	phoneNumber: z.string().min(5, {message: 'Broj telefona nije ispravan'}),
	address: z.string().min(2, {message: 'Adresa nije ispravna'}),
	city: z.string().min(2, {message: 'Grad nije ispravan'}),
	price: z.string().min(1, {message: 'Cena nije ispravna'}),
	// min(4): MKD/SL/BG tržišta imaju 4-cifrene poštanske brojeve
	zipCode: z.string().min(4, {message: 'Poštanski broj nije ispravan'}),
	email: z.string().min(0, {message: 'Email adresa nije ispravna'}),
	companyName: z.string().optional(), // Anti-bot field - validation happens server-side
	// upSell: z.boolean().optional(),
	// shippingPrice: z.string(),
});
