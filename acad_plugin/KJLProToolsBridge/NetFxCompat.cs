#if NETFRAMEWORK
using System.Collections.Generic;
using System.Linq;

namespace System.Runtime.CompilerServices
{
    internal static class IsExternalInit
    {
    }
}

namespace KJLProToolsBridge
{
    internal static class NetFxExtensions
    {
        public static TValue GetValueOrDefault<TKey, TValue>(
            this IReadOnlyDictionary<TKey, TValue> dictionary,
            TKey key,
            TValue defaultValue = default!)
        {
            return dictionary != null && dictionary.TryGetValue(key, out var value)
                ? value
                : defaultValue;
        }

        public static bool TryAdd<TKey, TValue>(
            this IDictionary<TKey, TValue> dictionary,
            TKey key,
            TValue value)
        {
            if (dictionary == null || dictionary.ContainsKey(key))
                return false;
            dictionary.Add(key, value);
            return true;
        }

        public static HashSet<T> ToHashSet<T>(
            this IEnumerable<T> source,
            IEqualityComparer<T>? comparer = null)
        {
            return comparer == null
                ? new HashSet<T>(source)
                : new HashSet<T>(source, comparer);
        }

        public static bool Contains(this string source, string value, StringComparison comparisonType)
        {
            return source != null && source.IndexOf(value, comparisonType) >= 0;
        }

        public static bool Contains(this string source, char value)
        {
            return source != null && source.IndexOf(value) >= 0;
        }

        public static bool StartsWith(this string source, char value)
        {
            return !string.IsNullOrEmpty(source) && source[0] == value;
        }

        public static bool EndsWith(this string source, char value)
        {
            return !string.IsNullOrEmpty(source) && source[source.Length - 1] == value;
        }

        public static string Replace(
            this string source,
            string oldValue,
            string newValue,
            StringComparison comparisonType)
        {
            if (source == null || string.IsNullOrEmpty(oldValue))
                return source ?? string.Empty;

            if (comparisonType == StringComparison.Ordinal)
                return source.Replace(oldValue, newValue);

            var sb = new System.Text.StringBuilder(source.Length);
            int index = 0;
            while (true)
            {
                int found = source.IndexOf(oldValue, index, comparisonType);
                if (found < 0)
                {
                    sb.Append(source, index, source.Length - index);
                    break;
                }
                sb.Append(source, index, found - index);
                sb.Append(newValue);
                index = found + oldValue.Length;
            }
            return sb.ToString();
        }
    }
}
#endif
