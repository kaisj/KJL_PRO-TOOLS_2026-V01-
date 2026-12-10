#if NETFRAMEWORK
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

namespace System.Runtime.CompilerServices
{
    internal static class IsExternalInit
    {
    }

    [AttributeUsage(AttributeTargets.Method, Inherited = false)]
    internal sealed class ModuleInitializerAttribute : Attribute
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

#if NET45
namespace System.Text.Json
{
    public enum JsonValueKind
    {
        Undefined = 0,
        Object = 1,
        Array = 2,
        String = 3,
        Number = 4,
        True = 5,
        False = 6,
        Null = 7
    }

    public sealed class JsonException : Exception
    {
        public JsonException() { }
        public JsonException(string message) : base(message) { }
        public JsonException(string message, Exception innerException) : base(message, innerException) { }
    }

    public sealed class JsonSerializerOptions
    {
        public object? PropertyNamingPolicy { get; set; }
        public bool WriteIndented { get; set; }
        public bool PropertyNameCaseInsensitive { get; set; }
    }

    public readonly struct JsonProperty
    {
        public string Name { get; }
        public JsonElement Value { get; }

        internal JsonProperty(string name, JsonElement value)
        {
            Name = name;
            Value = value;
        }
    }

    public readonly struct JsonElement
    {
        private readonly Newtonsoft.Json.Linq.JToken? _token;

        internal JsonElement(Newtonsoft.Json.Linq.JToken? token)
        {
            _token = token;
        }

        public JsonValueKind ValueKind
        {
            get
            {
                if (_token == null) return JsonValueKind.Undefined;
                switch (_token.Type)
                {
                    case Newtonsoft.Json.Linq.JTokenType.Object:
                        return JsonValueKind.Object;
                    case Newtonsoft.Json.Linq.JTokenType.Array:
                        return JsonValueKind.Array;
                    case Newtonsoft.Json.Linq.JTokenType.Integer:
                    case Newtonsoft.Json.Linq.JTokenType.Float:
                        return JsonValueKind.Number;
                    case Newtonsoft.Json.Linq.JTokenType.Boolean:
                        return ((Newtonsoft.Json.Linq.JValue)_token).Value is bool b && b ? JsonValueKind.True : JsonValueKind.False;
                    case Newtonsoft.Json.Linq.JTokenType.Null:
                    case Newtonsoft.Json.Linq.JTokenType.Undefined:
                        return JsonValueKind.Null;
                    default:
                        return JsonValueKind.String;
                }
            }
        }

        public bool TryGetProperty(string propertyName, out JsonElement value)
        {
            if (_token is Newtonsoft.Json.Linq.JObject obj && obj.TryGetValue(propertyName, out var propToken))
            {
                value = new JsonElement(propToken);
                return true;
            }
            value = default;
            return false;
        }

        public int GetArrayLength()
        {
            return _token is Newtonsoft.Json.Linq.JArray arr ? arr.Count : 0;
        }

        public IEnumerable<JsonElement> EnumerateArray()
        {
            if (_token is Newtonsoft.Json.Linq.JArray arr)
            {
                foreach (var item in arr)
                    yield return new JsonElement(item);
            }
        }

        public IEnumerable<JsonProperty> EnumerateObject()
        {
            if (_token is Newtonsoft.Json.Linq.JObject obj)
            {
                foreach (var prop in obj.Properties())
                    yield return new JsonProperty(prop.Name, new JsonElement(prop.Value));
            }
        }

        public string? GetString()
        {
            if (_token == null || _token.Type == Newtonsoft.Json.Linq.JTokenType.Null)
                return null;
            return _token.Type == Newtonsoft.Json.Linq.JTokenType.String
                ? (string?)((Newtonsoft.Json.Linq.JValue)_token).Value
                : _token.ToString();
        }

        public string GetRawText()
        {
            return _token == null ? string.Empty : _token.ToString(Newtonsoft.Json.Formatting.None);
        }

        public bool TryGetDouble(out double value)
        {
            if (_token != null && (_token.Type == Newtonsoft.Json.Linq.JTokenType.Integer || _token.Type == Newtonsoft.Json.Linq.JTokenType.Float))
            {
                try
                {
                    value = Convert.ToDouble(((Newtonsoft.Json.Linq.JValue)_token).Value, CultureInfo.InvariantCulture);
                    return true;
                }
                catch
                {
                }
            }
            value = 0.0;
            return false;
        }

        public bool TryGetInt32(out int value)
        {
            if (_token != null && _token.Type == Newtonsoft.Json.Linq.JTokenType.Integer)
            {
                try
                {
                    value = Convert.ToInt32(((Newtonsoft.Json.Linq.JValue)_token).Value, CultureInfo.InvariantCulture);
                    return true;
                }
                catch
                {
                }
            }
            else if (_token != null && _token.Type == Newtonsoft.Json.Linq.JTokenType.Float)
            {
                try
                {
                    double d = Convert.ToDouble(((Newtonsoft.Json.Linq.JValue)_token).Value, CultureInfo.InvariantCulture);
                    if (!double.IsNaN(d) && !double.IsInfinity(d) && d >= int.MinValue && d <= int.MaxValue && Math.Truncate(d) == d)
                    {
                        value = (int)d;
                        return true;
                    }
                }
                catch
                {
                }
            }
            value = 0;
            return false;
        }

        public double GetDouble()
        {
            if (TryGetDouble(out var d)) return d;
            throw new InvalidOperationException("Element is not a JSON number.");
        }

        public int GetInt32()
        {
            if (TryGetInt32(out var i)) return i;
            throw new InvalidOperationException("Element is not a 32-bit JSON integer.");
        }

        public bool GetBoolean()
        {
            if (_token != null && _token.Type == Newtonsoft.Json.Linq.JTokenType.Boolean && ((Newtonsoft.Json.Linq.JValue)_token).Value is bool b)
                return b;
            throw new InvalidOperationException("Element is not a JSON boolean.");
        }

        public JsonElement Clone()
        {
            return new JsonElement(_token?.DeepClone());
        }
    }

    public sealed class JsonDocument : IDisposable
    {
        public JsonElement RootElement { get; }

        private JsonDocument(JsonElement root)
        {
            RootElement = root;
        }

        public static JsonDocument Parse(string json)
        {
            try
            {
                using var sr = new StringReader(json ?? string.Empty);
                using var reader = new Newtonsoft.Json.JsonTextReader(sr)
                {
                    DateParseHandling = Newtonsoft.Json.DateParseHandling.None,
                    FloatParseHandling = Newtonsoft.Json.FloatParseHandling.Double
                };
                var token = Newtonsoft.Json.Linq.JToken.ReadFrom(reader);
                return new JsonDocument(new JsonElement(token));
            }
            catch (Newtonsoft.Json.JsonException ex)
            {
                throw new JsonException(ex.Message, ex);
            }
        }

        public void Dispose()
        {
        }
    }

    public static class JsonSerializer
    {
        public static string Serialize<T>(T value, JsonSerializerOptions? options = null)
        {
            var formatting = (options != null && options.WriteIndented)
                ? Newtonsoft.Json.Formatting.Indented
                : Newtonsoft.Json.Formatting.None;
            return Newtonsoft.Json.JsonConvert.SerializeObject(value, formatting);
        }

        public static T? Deserialize<T>(string json, JsonSerializerOptions? options = null)
        {
            try
            {
                return Newtonsoft.Json.JsonConvert.DeserializeObject<T>(json);
            }
            catch (Newtonsoft.Json.JsonException ex)
            {
                throw new JsonException(ex.Message, ex);
            }
        }
    }
}
#endif
