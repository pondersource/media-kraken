// TODO replace with @noeldemartin/utils on update
import { atomicBuild } from '@/atomic/host';

const iframeQuery = new URLSearchParams();

export function updateQueryParameters(parameters: Record<string, string | undefined>): void {
    if (atomicBuild) {
        for (const [key, value] of Object.entries(parameters)) {
            if (value) iframeQuery.set(key, value);
            else iframeQuery.delete(key);
        }
        return;
    }

    const url = Object.entries(parameters).reduce(
        (_url, [parameter, value]) => {
            value
                ? _url.searchParams.set(parameter, value)
                : _url.searchParams.delete(parameter);

            return _url;
        },
        new URL(location.href),
    );

    history.replaceState(null, document.title, url.href);
}

export function getQueryParameter<T extends string = string>(parameter: string): string | null {
    if (atomicBuild) return iframeQuery.get(parameter);

    const url = new URL(location.href);
    const queryParameters = {} as Record<string, string>;

    url.searchParams.forEach((value, key) => (queryParameters[key] = value));

    return queryParameters[parameter] ?? null;
}
