import SwiftUI

@main
struct ZylodApp: App {
    init() {
        AppCaretHeight.install()
        // F5 — permanent provenance visibility: one line at every launch so
        // `log stream --predicate 'category == "ZylodProvenance"'` proves
        // exactly which build is running and which endpoints it will consider
        // (docs/PROVENANCE.md).
        WebProvenance.logAppIdentity(candidates: ServerConfig.candidates)
    }

    var body: some Scene {
        WindowGroup {
            // Deep links (zylod:// + https zylod.com) are handled by RootView's
            // own DeepLinkCenter via .onOpenURL — a single bus, so a URL can
            // never be routed twice. (An earlier draft also registered an
            // onOpenURL here on a second DeepLinkCenter instance; removed as
            // part of the Task 3-finish consistency pass.)
            RootView()
        }
    }
}

import UIKit
import ObjectiveC.runtime

// Centralized native insertion-caret geometry; keep width, tint and blink unchanged.
@MainActor
private enum AppCaretHeight {
    private static var installed = false
    static func install() {
        guard !installed else { return }
        installed = true
        exchange(UITextField.self, #selector(UITextField.caretRect(for:)), #selector(UITextField.appTallCaretRect(for:)))
        exchange(UITextView.self, #selector(UITextView.caretRect(for:)), #selector(UITextView.appTallCaretRect(for:)))
    }
    private static func exchange(_ type: AnyClass, _ original: Selector, _ replacement: Selector) {
        guard let old = class_getInstanceMethod(type, original),
              let new = class_getInstanceMethod(type, replacement) else { return }
        if class_addMethod(type, original, method_getImplementation(new), method_getTypeEncoding(new)) {
            class_replaceMethod(type, replacement, method_getImplementation(old), method_getTypeEncoding(old))
        } else {
            method_exchangeImplementations(old, new)
        }
    }
    static func taller(_ rect: CGRect) -> CGRect {
        guard !rect.isNull, !rect.isInfinite, rect.height > 0 else { return rect }
        return rect.insetBy(dx: 0, dy: -rect.height * 0.125)
    }
}
extension UITextField {
    @objc fileprivate dynamic func appTallCaretRect(for position: UITextPosition) -> CGRect {
        let rect = appTallCaretRect(for: position)
        return isFirstResponder && window != nil ? AppCaretHeight.taller(rect) : rect
    }
}
extension UITextView {
    @objc fileprivate dynamic func appTallCaretRect(for position: UITextPosition) -> CGRect {
        let rect = appTallCaretRect(for: position)
        return isEditable && isFirstResponder && window != nil ? AppCaretHeight.taller(rect) : rect
    }
}
