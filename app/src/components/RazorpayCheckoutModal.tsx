import React, { useMemo } from "react";
import { ActivityIndicator, Modal, SafeAreaView, Text, TouchableOpacity, View } from "react-native";
import { WebView, WebViewMessageEvent } from "react-native-webview";

export interface RazorpaySuccessPayload {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

export function RazorpayCheckoutModal({
  visible,
  keyId,
  orderId,
  amountPaise,
  currency = "INR",
  description = "VivoQuest Extra Care",
  onSuccess,
  onFailed,
  onDismiss,
}: {
  visible: boolean;
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency?: string;
  description?: string;
  onSuccess: (res: RazorpaySuccessPayload) => void;
  onFailed: (reason: string) => void;
  onDismiss: () => void;
}) {
  const html = useMemo(() => {
    const safeKey = JSON.stringify(keyId);
    const safeOrder = JSON.stringify(orderId);
    const safeDesc = JSON.stringify(description);
    const safeCurr = JSON.stringify(currency);
    return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #F5F3FF; display: flex; align-items: center; justify-content: center; min-height: 100vh; color: #1E1540; }
    .box { text-align: center; padding: 24px; }
  </style>
</head>
<body>
  <div class="box"><p>Opening Razorpay Checkout...</p></div>
  <script>
    (function() {
      function post(obj) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify(obj));
        }
      }
      function start() {
        if (typeof Razorpay === "undefined") {
          post({ type: "failed", reason: "Could not load Razorpay Checkout." });
          return;
        }
        var options = {
          key: ${safeKey},
          amount: ${Number(amountPaise)},
          currency: ${safeCurr},
          name: "VivoQuest",
          description: ${safeDesc},
          order_id: ${safeOrder},
          theme: { color: "#5B33D6" },
          handler: function(response) {
            post({
              type: "success",
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_signature: response.razorpay_signature
            });
          },
          modal: {
            ondismiss: function() {
              post({ type: "dismissed" });
            }
          }
        };
        var rzp = new Razorpay(options);
        rzp.on("payment.failed", function(resp) {
          var msg = (resp && resp.error && (resp.error.description || resp.error.reason)) || "Payment failed";
          post({ type: "failed", reason: msg });
        });
        rzp.open();
      }
      window.addEventListener("load", start);
    })();
  </script>
</body>
</html>`;
  }, [keyId, orderId, amountPaise, currency, description]);

  function handleMessage(event: WebViewMessageEvent) {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === "success") {
        onSuccess({
          razorpay_payment_id: String(data.razorpay_payment_id || ""),
          razorpay_order_id: String(data.razorpay_order_id || ""),
          razorpay_signature: String(data.razorpay_signature || ""),
        });
      } else if (data.type === "failed") {
        onFailed(String(data.reason || "Payment failed"));
      } else if (data.type === "dismissed") {
        onDismiss();
      }
    } catch {
      onDismiss();
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onDismiss}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#F5F3FF" }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 16,
            paddingVertical: 12,
            backgroundColor: "#3F1FA8",
          }}
        >
          <Text style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "800" }}>
            Razorpay Checkout
          </Text>
          <TouchableOpacity
            onPress={onDismiss}
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.2)" }}
          >
            <Text style={{ color: "#FFFFFF", fontWeight: "700" }}>Cancel</Text>
          </TouchableOpacity>
        </View>
        {visible ? (
          <WebView
            originWhitelist={["*"]}
            source={{ html }}
            onMessage={handleMessage}
            javaScriptEnabled
            domStorageEnabled
            startInLoadingState
            renderLoading={() => (
              <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                <ActivityIndicator size="large" color="#5B33D6" />
              </View>
            )}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}
