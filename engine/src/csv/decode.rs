use std::borrow::Cow;

use encoding_rs::{UTF_16BE, UTF_16LE, WINDOWS_1252};
use serde::Serialize;

use crate::error::EngineError;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum Encoding {
    #[serde(rename = "utf-8")]
    Utf8,
    #[serde(rename = "utf-16")]
    Utf16,
    /// Older Western European files, for example from Excel on Windows.
    #[serde(rename = "windows-1252")]
    Windows1252,
}

/// Turns a file into UTF-8 text. A file that is UTF-8 already is not copied.
pub fn decode(bytes: &[u8]) -> Result<(Cow<'_, str>, Encoding), EngineError> {
    let (text, encoding) = if let Some(rest) = bytes.strip_prefix(b"\xff\xfe") {
        let text = UTF_16LE.decode_without_bom_handling_and_without_replacement(rest);
        (text, Encoding::Utf16)
    } else if let Some(rest) = bytes.strip_prefix(b"\xfe\xff") {
        let text = UTF_16BE.decode_without_bom_handling_and_without_replacement(rest);
        (text, Encoding::Utf16)
    } else {
        let rest = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
        match std::str::from_utf8(rest) {
            Ok(text) => (Some(Cow::Borrowed(text)), Encoding::Utf8),
            Err(_) if is_damaged_utf8(rest) => (None, Encoding::Utf8),
            Err(_) => (decode_windows_1252(rest), Encoding::Windows1252),
        }
    };

    // Text never holds a zero byte. Spreadsheets, images and archives do.
    text.filter(|text| !text.as_bytes().contains(&0))
        .map(|text| (text, encoding))
        .ok_or(EngineError::UnreadableText)
}

/// Any byte can be Windows-1252, so a UTF-8 file with one broken letter would
/// turn into `Ã©` everywhere. More good UTF-8 letters than bad ones gives it away.
fn is_damaged_utf8(bytes: &[u8]) -> bool {
    let (mut good, mut bad) = (0_usize, 0_usize);
    for chunk in bytes.utf8_chunks() {
        good += chunk.valid().chars().filter(|c| !c.is_ascii()).count();
        bad += usize::from(!chunk.invalid().is_empty());
    }
    good > bad
}

/// Gives nothing if the file uses one of the five bytes without a meaning.
fn decode_windows_1252(bytes: &[u8]) -> Option<Cow<'_, str>> {
    let has_meaning = |byte: &u8| !matches!(byte, 0x81 | 0x8d | 0x8f | 0x90 | 0x9d);
    let (text, _) = WINDOWS_1252.decode_without_bom_handling(bytes);
    bytes.iter().all(has_meaning).then_some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(bytes: &[u8]) -> (String, Encoding) {
        let (text, encoding) = decode(bytes).unwrap();
        (text.into_owned(), encoding)
    }

    #[test]
    fn reads_utf_8_with_and_without_a_mark() {
        for file in ["José €", "\u{feff}José €"] {
            assert_eq!(text(file.as_bytes()), ("José €".into(), Encoding::Utf8));
        }
    }

    #[test]
    fn reads_utf_16_in_both_byte_orders() {
        let units: Vec<u16> = "\u{feff}José 😀".encode_utf16().collect();
        let little: Vec<u8> = units.iter().flat_map(|u| u.to_le_bytes()).collect();
        let big: Vec<u8> = units.iter().flat_map(|u| u.to_be_bytes()).collect();
        for file in [little, big] {
            assert_eq!(text(&file), ("José 😀".into(), Encoding::Utf16));
        }
    }

    #[test]
    fn reads_windows_1252() {
        let expected = ("José, “5 €”".into(), Encoding::Windows1252);
        assert_eq!(text(b"Jos\xe9, \x935 \x80\x94"), expected);
    }

    #[test]
    fn refuses_what_is_not_clearly_text() {
        for file in [
            &b"PK\x03\x04\x14\x00\x06\x00"[..],  // a spreadsheet
            b"\xff\xfea\x00\x00",                // half a letter at the end
            b"a\x00,\x00b\x00",                  // UTF-16 without a mark
            b"Jos\xc3\xa9,Zo\xc3\xab,Ren\xc3\n", // one broken letter
            b"a,\x81\n",
        ] {
            assert!(matches!(decode(file), Err(EngineError::UnreadableText)));
        }
    }
}
