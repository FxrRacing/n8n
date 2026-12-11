/**
 * Whether the domain of `email` is in `allowedDomains`, a comma-separated list. An empty list
 * allows every domain.
 */
export function emailDomainAllowed(email: string, allowedDomains: string): boolean {
	const allowed = allowedDomains
		.split(',')
		.map((d) => d.trim().toLowerCase())
		.filter(Boolean);
	if (allowed.length === 0) return true;
	const domain = email.split('@')[1]?.toLowerCase() ?? '';
	return allowed.includes(domain);
}
