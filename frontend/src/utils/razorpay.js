let loading;

export function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        loading = undefined;
        reject(new Error('Unable to load Razorpay. Please try again.'));
      };
      document.head.appendChild(script);
    });
  }
  return loading;
}
