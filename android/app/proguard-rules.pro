# Keep Capacitor plugins and Pago native bridge intact
-keep class app.pago.finance.PagoNativePlugin { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
